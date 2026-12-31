import { afterEach, describe, expect, it } from 'bun:test';
import { createEventPipeline } from '../event-pipeline';

const savedDocument = globalThis.document;
const savedWindow = globalThis.window;

afterEach(() => {
  globalThis.document = savedDocument;
  globalThis.window = savedWindow;
});

describe('createEventPipeline — system resume reconnect', () => {
  it('reconnects immediately on openchamber:system-resume event', async () => {
    const winListeners = {};
    globalThis.document = {
      visibilityState: 'visible',
      addEventListener() {},
      removeEventListener() {},
    };
    globalThis.window = {
      location: {
        href: 'http://127.0.0.1:3000/',
        origin: 'http://127.0.0.1:3000',
      },
      addEventListener(event, handler) { winListeners[event] = handler; },
      removeEventListener(event) { delete winListeners[event]; },
    };

    const disconnectReasons = [];
    let reconnectCount = 0;
    const eventCalls = [];

    let sdkCallIndex = 0;
    let releaseFirstStream;
    const firstHold = new Promise((resolve) => { releaseFirstStream = resolve; });

    const sdk = {
      event: {
        // Accept options with signal so the mock generator can abort.
        subscribe: (options) => {
          const callIndex = sdkCallIndex++;
          eventCalls.push(callIndex);
          const signal = options?.signal;
          if (callIndex === 0) {
            return (async function* () {
                yield { id: 'evt_1', created: 1000, location: { directory: '/repo' }, type: 'session.status', data: { sessionID: 's1', status: { type: 'idle' } } };
                // Wait for either the hold promise or abort signal.
                await Promise.race([
                  firstHold,
                  new Promise((_, reject) => {
                    if (signal?.aborted) { reject(signal.reason || new DOMException('Aborted', 'AbortError')); return; }
                    signal?.addEventListener('abort', () => {
                      reject(signal.reason || new DOMException('Aborted', 'AbortError'));
                    });
                  }),
                ]);
              })();
          }
          return (async function* () {
              yield { id: 'evt_1', created: 1000, location: { directory: '/repo' }, type: 'session.status', data: { sessionID: 's1', status: { type: 'idle' } } };
              await new Promise(() => {});
            })();
        },
      },
    };

    const connected = Promise.withResolvers();
    const recovered = Promise.withResolvers();
    const { cleanup } = createEventPipeline({
      sdk,
      transport: 'sse',
      heartbeatTimeoutMs: 60_000,
      reconnectDelayMs: 60_000,
      onEvent: () => {},
      onDisconnect: (reason) => {
        disconnectReasons.push(reason);
      },
      onReconnect: () => {
        reconnectCount += 1;
        // onReconnect fires on the initial connect too (count=1),
        // so wait for the second reconnect (count=2) triggered by resume.
        if (reconnectCount === 1) connected.resolve();
        if (reconnectCount === 2) {
          recovered.resolve();
        }
      },
    });

    try {
      await connected.promise;
      const handler = winListeners['openchamber:system-resume'];
      if (handler) handler();
      await recovered.promise;

      // Should have made two SDK calls: initial connect + reconnect after resume.
      expect(eventCalls.length).toBe(2);
      // Disconnect reason should include system_resume.
      expect(disconnectReasons.some((r) => r.includes('system_resume'))).toBe(true);
    } finally {
      cleanup();
      releaseFirstStream();
    }
  });

  it('interrupts hidden retry backoff on openchamber:system-resume even while visibilityState lags as hidden', async () => {
    const winListeners = new Map();
    globalThis.document = {
      visibilityState: 'hidden',
      addEventListener() {},
      removeEventListener() {},
    };
    globalThis.window = {
      location: {
        href: 'http://127.0.0.1:3000/',
        origin: 'http://127.0.0.1:3000',
      },
      addEventListener(event, handler) {
        const set = winListeners.get(event) ?? new Set();
        set.add(handler);
        winListeners.set(event, set);
      },
      removeEventListener(event, handler) {
        winListeners.get(event)?.delete(handler);
      },
    };

    let calls = 0;
    const failedOnce = Promise.withResolvers();
    const reconnected = Promise.withResolvers();
    const sdk = {
      event: {
        subscribe: () => {
          calls += 1;
          if (calls === 1) {
            return (async function* () {
              failedOnce.resolve();
              throw new Error('suspended while hidden');
            })();
          }
          return (async function* () {
            yield { id: 'evt_2', created: 2000, location: { directory: '/repo' }, type: 'session.status', data: { sessionID: 's1', status: { type: 'idle' } } };
            await new Promise(() => {});
          })();
        },
      },
    };

    const { cleanup } = createEventPipeline({
      sdk,
      transport: 'sse',
      heartbeatTimeoutMs: 60_000,
      reconnectDelayMs: 60_000,
      onEvent: () => {},
      onDisconnect: () => {},
      onReconnect: () => {
        reconnected.resolve();
      },
    });

    try {
      await failedOnce.promise;
      // Wait for catch/waitForRetry registration in the pipeline loop.
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
      for (const handler of [...(winListeners.get('openchamber:system-resume') ?? [])]) handler();
      await reconnected.promise;
      expect(calls).toBe(2);
    } finally {
      cleanup();
    }
  });
});
