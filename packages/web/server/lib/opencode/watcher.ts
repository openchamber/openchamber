import { createUpstreamSseReader } from '../event-stream/upstream-reader.js';
import { translateWireEvent } from '../event-stream/translate-v2.js';
import type { JsonObject, JsonValue, TimeoutMs } from '../event-stream/contracts.js';
import type { createGlobalMessageStreamHub } from '../event-stream/global-hub.js';
import type { UpstreamFetch } from '../event-stream/upstream-reader.js';
import type { TranslatedEvent } from '../event-stream/translate-v2.js';

export interface OpenCodeWatcherDependencies {
  waitForOpenCodePort: () => Promise<number | null | void>;
  buildOpenCodeUrl: (route: string, prefix: string) => string | URL;
  getOpenCodeAuthHeaders: () => Record<string, string>;
  onPayload: (payload: TranslatedEvent, options: { spaceId: string | null; nodeId: string | null }) => void;
  onConnect?: (() => void | Promise<void>) | null;
  onDisconnect?: (() => void) | null;
  onWirePayload?: ((payload: JsonValue, options: { spaceId: string | null; nodeId: string | null }) => void) | null;
  fetchImpl?: UpstreamFetch;
  upstreamStallTimeoutMs?: TimeoutMs;
  upstreamReconnectDelayMs?: TimeoutMs;
  globalEventHub?: Pick<ReturnType<typeof createGlobalMessageStreamHub>, 'subscribeEvent' | 'subscribeStatus' | 'start' | 'isConnected'> | null;
}
const isEventObject = (value: JsonValue | undefined): value is JsonObject => Boolean(value && typeof value === 'object');
const hasErrorFields = (value: unknown): value is { error?: unknown; message?: unknown } => value != null;
const errorFields = <Value>(value: Value) => hasErrorFields(value) ? value : undefined;

export const createOpenCodeWatcherRuntime = (deps: OpenCodeWatcherDependencies) => {
  const {
    waitForOpenCodePort,
    buildOpenCodeUrl,
    getOpenCodeAuthHeaders,
    onPayload,
    onConnect = null,
    onDisconnect = null,
    onWirePayload = null,
    fetchImpl = fetch,
    upstreamStallTimeoutMs,
    upstreamReconnectDelayMs = 1000,
    globalEventHub = null,
  } = deps;

  let abortController: AbortController | null = null;
  let startPromise: Promise<void> | null = null;
  let reader: ReturnType<typeof createUpstreamSseReader> | null = null;
  let unsubscribeEvent: (() => void) | null = null;
  let unsubscribeStatus: (() => void) | null = null;

  const emitTranslated = (
    payload: JsonValue,
    isActive: () => boolean,
    spaceId: string | null = null,
    nodeId: string | null = null,
  ) => {
    if (!isActive()) return;
    onWirePayload?.(payload, { spaceId, nodeId });
    if (!isActive()) return;
    for (const translated of translateWireEvent(payload)) {
      if (!isActive()) return;
      onPayload(translated, { spaceId, nodeId });
    }
  };

  const notifyConnected = (isActive: () => boolean) => {
    if (!onConnect || !isActive()) return;
    void Promise.resolve().then(() => {
      if (!isActive()) return;
      return onConnect();
    }).catch((error) => {
      console.warn('[PushWatcher] reading running sessions failed:', errorFields(error)?.message ?? error);
    });
  };

  const unwrapGlobalEventPayload = (eventData: JsonValue) => {
    if (!isEventObject(eventData)) {
      return null;
    }

    if (isEventObject(eventData.payload)) {
      return eventData.payload;
    }

    return eventData;
  };

  const waitForReadiness = (signal: AbortSignal) => new Promise<void>((resolve, reject) => {
    if (signal.aborted) {
      resolve();
      return;
    }

    let settled = false;
    const settle = (finish: () => void) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener('abort', onAbort);
      finish();
    };
    const onAbort = () => settle(resolve);
    signal.addEventListener('abort', onAbort, { once: true });

    let readiness: Promise<number | null | void>;
    try {
      readiness = Promise.resolve(waitForOpenCodePort());
    } catch (error) {
      settle(() => reject(error));
      return;
    }

    readiness.then(
      () => settle(resolve),
      (error) => settle(() => reject(error)),
    );
  });

  const start = (): Promise<void> => {
    if (startPromise) {
      return startPromise;
    }
    if (abortController) {
      return Promise.resolve();
    }

    const controller = new AbortController();
    const signal = controller.signal;
    abortController = controller;
    const isActive = () => abortController === controller && !signal.aborted;

    const run = (async () => {
      try {
        await waitForReadiness(signal);
        if (!isActive()) {
          return;
        }

        if (globalEventHub) {
          unsubscribeEvent = globalEventHub.subscribeEvent((event) => {
            if (!isActive()) {
              return;
            }
            const payload = unwrapGlobalEventPayload(event.payload);
            if (!payload) {
              return;
            }
            emitTranslated(payload, isActive, event.spaceId ?? null, event.nodeId ?? null);
          }, { remotes: true });
          unsubscribeStatus = globalEventHub.subscribeStatus((status) => {
            if (!isActive()) {
              return;
            }
            if (status.type === 'connect') {
              console.log('[PushWatcher] connected');
              notifyConnected(isActive);
              return;
            }
            if (status.type === 'error' || status.type === 'initial-error') {
              console.warn('[PushWatcher] disconnected', errorFields(errorFields(status.error)?.error)?.message ?? errorFields(status.error)?.message ?? status.error);
            }
            if (status.type === 'disconnect' || status.type === 'error' || status.type === 'initial-error') onDisconnect?.();
          });
          globalEventHub.start();
          if (isActive() && globalEventHub.isConnected()) notifyConnected(isActive);
          return;
        }

        reader = createUpstreamSseReader({
          signal,
          buildUrl: () => buildOpenCodeUrl('/api/event', ''),
          getHeaders: getOpenCodeAuthHeaders,
          fetchImpl,
          stallTimeoutMs: upstreamStallTimeoutMs,
          reconnectDelayMs: upstreamReconnectDelayMs,
          onConnect() {
            if (!isActive()) {
              return;
            }
            console.log('[PushWatcher] connected');
            notifyConnected(isActive);
          },
          onEvent(event) {
            if (!isActive()) {
              return;
            }
            const payload = unwrapGlobalEventPayload(event.payload);
            if (!payload) {
              return;
            }
            emitTranslated(payload, isActive);
          },
          onDisconnect() {
            if (!isActive()) {
              return;
            }
            onDisconnect?.();
          },
          onError(error) {
            if (!isActive()) {
              return;
            }
            console.warn('[PushWatcher] disconnected', errorFields(errorFields(error)?.error)?.message ?? errorFields(error)?.message ?? error);
            onDisconnect?.();
          },
        });

        void reader.start();
      } catch (error) {
        if (isActive()) {
          stop();
        }
        throw error;
      } finally {
        if (abortController === controller) {
          startPromise = null;
        }
      }
    })();

    if (isActive()) {
      startPromise = run;
    }
    return run;
  };

  const stop = () => {
    if (!abortController) {
      return;
    }
    const currentController = abortController;
    const currentReader = reader;
    const currentUnsubscribeEvent = unsubscribeEvent;
    const currentUnsubscribeStatus = unsubscribeStatus;

    abortController = null;
    startPromise = null;
    reader = null;
    unsubscribeEvent = null;
    unsubscribeStatus = null;

    for (const cleanup of [
      () => currentController.abort(),
      () => currentReader?.stop(),
      () => currentUnsubscribeEvent?.(),
      () => currentUnsubscribeStatus?.(),
    ]) {
      try {
        cleanup();
      } catch {
        continue;
      }
    }
  };

  return {
    start,
    stop,
  };
};
