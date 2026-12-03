import { setTimeout as delay } from 'node:timers/promises';
import { normalizeNotificationInput } from './notification-host-routing.mjs';
import { isRemovedHost } from './background-window-close.mjs';

const INITIAL_RETRY_MS = 1_000;
const MAX_RETRY_MS = 60_000;
const MAX_EVENT_CHARS = 256 * 1024;

const deliver = (frame, notify, ready) => {
  const body = frame.split('\n').filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trimStart()).join('\n');
  if (!body) return;
  let event;
  try { event = JSON.parse(body); } catch { return; }
  if (event?.type === 'openchamber:notification-stream-ready') ready();
  if (event?.type !== 'openchamber:notification' || event.properties?.toastOnly) return;
  notify(normalizeNotificationInput(event.properties));
};

async function readNotifications(stream, notify, ready) {
  let pending = '';
  for await (const chunk of stream.pipeThrough(new TextDecoderStream())) {
    pending += chunk;
    let boundary;
    while ((boundary = pending.indexOf('\n\n')) !== -1) {
      if (boundary > MAX_EVENT_CHARS) throw new Error('Oversized desktop notification stream event');
      deliver(pending.slice(0, boundary), notify, ready);
      pending = pending.slice(boundary + 2);
    }
    if (pending.length > MAX_EVENT_CHARS) throw new Error('Oversized desktop notification stream event');
  }
}

export function createBackgroundWindowNotifications({ isLocal, notify }) {
  const connections = new Map();
  let configuredHosts = null;
  return {
    stop() {
      for (const entry of connections.values()) entry.controller.abort();
      connections.clear();
    },
    retainHosts(hosts) {
      configuredHosts = hosts.map(({ id }) => ({ id }));
      for (const [key, entry] of connections) {
        if (!isRemovedHost(key, configuredHosts)) continue;
        entry.controller.abort();
        connections.delete(key);
      }
    },
    start({ runtime, storage, runtimeKey }) {
      if (!runtime?.apiBaseUrl || runtime.relayHostId || isLocal(runtime.apiBaseUrl)) return;
      if (configuredHosts && isRemovedHost(runtimeKey, configuredHosts)) return;
      const origin = URL.parse(runtime.apiBaseUrl);
      if (!origin || !['http:', 'https:'].includes(origin.protocol)) return;
      const key = runtimeKey || origin.href;
      const identity = JSON.stringify([runtime.apiBaseUrl, runtime.clientToken, runtime.requestHeaders]);
      const existing = connections.get(key);
      if (existing?.identity === identity) return existing.ready.promise;
      existing?.controller.abort();
      origin.pathname = `${origin.pathname.replace(/\/+$/, '')}/api/notifications/stream`;
      origin.search = '';
      origin.hash = '';
      const headers = new Headers(runtime.requestHeaders);
      if (runtime.clientToken) headers.set('authorization', `Bearer ${runtime.clientToken}`);
      headers.set('accept', 'text/event-stream');
      const entry = { controller: new AbortController(), identity, ready: Promise.withResolvers(), live: false };
      connections.set(key, entry);
      const { signal } = entry.controller;
      signal.addEventListener('abort', () => entry.ready.resolve(), { once: true });
      void (async () => {
        let retry = INITIAL_RETRY_MS;
        while (!signal.aborted) {
          try {
            const response = await storage.fetch(origin.href, { headers, signal, redirect: 'error' });
            if (response.ok && response.body && response.headers.get('content-type')?.startsWith('text/event-stream')) {
              await readNotifications(response.body, (payload) => {
                retry = INITIAL_RETRY_MS;
                if (!signal.aborted) notify({ ...payload, runtimeKey });
              }, () => {
                retry = INITIAL_RETRY_MS;
                entry.live = true;
                entry.ready.resolve();
              });
            } else {
              await response.body?.cancel();
              if (response.status >= 400 && response.status < 500 && ![408, 429].includes(response.status)) retry = MAX_RETRY_MS;
            }
          } catch {
            if (signal.aborted) return;
          }
          if (signal.aborted) return;
          if (entry.live) {
            entry.live = false;
            entry.ready = Promise.withResolvers();
          }
          await delay(retry, undefined, { signal });
          retry = Math.min(retry * 2, MAX_RETRY_MS);
        }
      })().catch(() => {});
      return entry.ready.promise;
    },
  };
}
