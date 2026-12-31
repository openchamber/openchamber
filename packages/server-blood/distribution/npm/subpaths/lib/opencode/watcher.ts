import { binding } from '../../native.js';
import { createUpstreamSseReader } from '../event-stream/upstream-reader.js';
import { translateWireEvent } from '../event-stream/translate-v2.js';
import type { GlobalStreamEvent, GlobalStreamStatus } from '../../../contracts/lib/event-stream/global-hub.js';
import type { UpstreamEvent } from '../../../contracts/lib/event-stream/contracts.js';
import type { UpstreamError } from '../../../contracts/lib/event-stream/upstream-reader.js';
import type * as API from '../../../contracts/lib/opencode/watcher.js';
export type * from '../../../contracts/lib/opencode/watcher.js';

type Dependencies = API.OpenCodeWatcherDependencies;
type Active = () => boolean;
type WatchEvent = GlobalStreamEvent | UpstreamEvent;
type WatchStatus = GlobalStreamStatus | { type: 'disconnect' } | { type: 'error'; error: UpstreamError };
const emit = binding<(api: Dependencies, event: WatchEvent, active: Active, translate: typeof translateWireEvent) => void>('core.watchEvent');
const notify = binding<(api: Dependencies, status: WatchStatus, active: Active, connect: () => void) => void>('core.watchStatus');

function ready(wait: Dependencies['waitForOpenCodePort'], signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const abort = () => resolve();
    signal.addEventListener('abort', abort, { once: true });
    try {
      Promise.resolve(wait()).then(() => resolve(), reject).finally(() => signal.removeEventListener('abort', abort));
    } catch (error) {
      signal.removeEventListener('abort', abort);
      reject(error);
    }
  });
}
export const createOpenCodeWatcherRuntime: typeof API.createOpenCodeWatcherRuntime = deps => {
  const { globalEventHub: hub, onConnect, buildOpenCodeUrl, waitForOpenCodePort } = deps;
  let live: AbortController | undefined;
  let starting: Promise<void> | undefined;
  let cleanup: (() => void)[] = [];
  function stop() {
    const tasks = cleanup;
    cleanup = [];
    live = undefined;
    starting = undefined;
    for (const close of tasks) {
      try { close(); } catch { continue; }
    }
  }
  function start() {
    if (starting) return starting;
    if (live) return Promise.resolve();
    const controller = new AbortController();
    live = controller;
    cleanup.push(() => controller.abort());
    const active = () => live === controller && !controller.signal.aborted;
    const connected = () => {
      if (!onConnect || !active()) return;
      void Promise.resolve().then(() => active() ? onConnect() : undefined)
        .catch(error => console.warn('[PushWatcher] reading running sessions failed:', error?.message ?? error));
    };
    const status = (value: WatchStatus) => notify(deps, value, active, connected);
    const event = (value: WatchEvent) => emit(deps, value, active, translateWireEvent);
    const run = async () => {
      try {
        await ready(waitForOpenCodePort, controller.signal);
        if (!active()) return;
        if (hub) {
          cleanup.push(hub.subscribeEvent(event, { remotes: true }));
          cleanup.push(hub.subscribeStatus(status));
          hub.start();
          if (active() && hub.isConnected()) connected();
        } else {
          const reader = createUpstreamSseReader({
            signal: controller.signal, buildUrl: () => buildOpenCodeUrl('/api/event', ''),
            getHeaders: deps.getOpenCodeAuthHeaders, fetchImpl: deps.fetchImpl ?? fetch,
            stallTimeoutMs: deps.upstreamStallTimeoutMs, reconnectDelayMs: deps.upstreamReconnectDelayMs ?? 1000,
            onConnect: () => status({ type: 'connect' }), onEvent: event,
            onDisconnect: () => status({ type: 'disconnect' }), onError: error => status({ type: 'error', error }),
          });
          cleanup.push(() => reader.stop());
          void reader.start();
        }
      } catch (error) {
        if (active()) stop();
        throw error;
      } finally { if (active()) starting = undefined; }
    };
    const promise = run();
    if (active()) starting = promise;
    return promise;
  }
  return { start, stop };
};
