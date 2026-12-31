import { Readable } from 'node:stream';
import { z } from 'zod';
import { binding } from '../../native.js';
import { collectCapped } from '../../stream-io.js';
import { createUpstreamSseReader } from '../event-stream/upstream-reader.js';
import type * as API from '../../../contracts/lib/upstreams/event-sources.js';
export type * from '../../../contracts/lib/upstreams/event-sources.js';

type Options = API.UpstreamEventSourcesOptions;
type ReaderOptions = Parameters<typeof createUpstreamSseReader>[0];
interface Stream extends Pick<ReaderOptions, 'onConnect' | 'onDisconnect' | 'stallTimeoutMs'> {
  path: string;
  label: string;
  onEvent: Options['onEvent'];
}

const requests = z.array(z.record(z.string(), z.json())).default([]);
const pendingSchema = z.record(z.string(), z.object({ permissions: requests, forms: requests }));
const statusSchema = z.looseObject({
  sessions: z.record(z.string(), z.unknown()).default({}),
  pending: pendingSchema.optional().catch(undefined),
  complete: z.boolean().optional(),
});
const applyStatus = binding<(status: z.infer<typeof statusSchema>, key: string, startedAt: number, onStatus: Options['onStatus'], onPending: Options['onPending']) => void>('npmFrame.status');

export const RECONNECT_CAP_MS = 60000;
export const reconnectDelayAfter = binding<typeof API.reconnectDelayAfter>('npmFrame.reconnect');
export const readCappedText: typeof API.readCappedText = async (body, cap) => {
  const bytes = await collectCapped(body, cap, () => body.destroy());
  if (!bytes) throw new Error(`the answer exceeds ${cap} bytes`);
  return bytes.toString('utf8');
};

export const createUpstreamEventSources: typeof API.createUpstreamEventSources = ({
  logTag, describe, request, eventPath, statusPath, onConnect, onDisconnect, onEvent, onStatus, onPending,
  control = null, errorCodeOf, logger = console, stallTimeoutMs, stateStallTimeoutMs,
}) => {
  const sources = new Map<string, () => void>();

  async function readStatus(key: string, isCurrent: () => boolean) {
    const startedAt = Date.now();
    const { statusCode, body } = await request(key, { path: statusPath, headers: { accept: 'application/json' }, timeoutMs: 10_000 });
    if (statusCode !== 200) {
      body.resume();
      throw new Error(`status ${statusCode}`);
    }
    const parsed = statusSchema.safeParse(JSON.parse(await readCappedText(body, 4 * 1024 * 1024)));
    if (isCurrent() && parsed.success) applyStatus(parsed.data, key, startedAt, onStatus, onPending);
  }

  async function seedStatus(key: string, isCurrent: () => boolean) {
    const delays = [250, 500];
    while (isCurrent()) {
      try {
        await readStatus(key, isCurrent);
        return;
      } catch (error) {
        if (!isCurrent()) return;
        const delay = delays.shift();
        if (delay === undefined) {
          logger.warn?.(`${logTag} could not read the status of ${describe(key)}: ${errorCodeOf(error) ?? (error instanceof Error ? error.message : String(error))}`);
          return;
        }
        await new Promise<void>(resolve => { setTimeout(resolve, delay); });
      }
    }
  }

  const open = (key: string, signal: AbortSignal, { path, label, onEvent: receive, ...hooks }: Stream) => createUpstreamSseReader({
    ...hooks,
    signal,
    reconnectDelayMs: reconnectDelayAfter,
    buildUrl: () => new URL(`http://upstream${path}`),
    async fetchImpl(_url, { headers, signal: attempt }) {
      const { statusCode, headers: answered, body } = await request(key, { path, headers });
      const stop = () => { body.destroy(); };
      if (attempt?.aborted) { stop(); throw new Error('aborted'); }
      attempt?.addEventListener('abort', stop, { once: true });
      const ok = statusCode === 200 && String(answered['content-type'] ?? '').includes('text/event-stream');
      return { ok, status: statusCode, body: ok ? Readable.toWeb(body) : null };
    },
    onEvent: ({ payload }) => receive(key, payload),
    onError(error) {
      if (signal.aborted) return;
      const code = 'status' in error ? error.status : errorCodeOf(error.error) ?? '';
      logger.warn?.(`${logTag} ${label} of ${describe(key)}: ${`${error.type} ${code}`.trim()}`);
    },
  });

  function stop(key: string) {
    const close = sources.get(key);
    sources.delete(key);
    close?.();
    return close !== undefined;
  }

  return {
    start(key) {
      if (sources.has(key)) return;
      const controller = new AbortController();
      const { signal } = controller;
      let connection = 0;
      let everConnected = false;
      const readers = [open(key, signal, {
        path: eventPath, label: 'event stream', stallTimeoutMs, onEvent,
        onConnect() {
          const wasReady = everConnected;
          everConnected = true;
          onConnect(key, wasReady);
          const current = ++connection;
          void seedStatus(key, () => !signal.aborted && current === connection);
        },
        onDisconnect({ reason }) {
          connection += 1;
          if (everConnected && reason !== 'stopped') onDisconnect(key);
        },
      })];
      if (control) {
        readers.unshift(open(key, signal, {
          path: control.path, label: `stream ${control.path}`, stallTimeoutMs: stateStallTimeoutMs,
          onEvent: (id, payload) => control.onEvent(id, payload),
          onConnect: () => control.onConnect(key, () => !signal.aborted),
          onDisconnect: () => control.onDisconnect?.(key),
        }));
      }
      sources.set(key, () => {
        controller.abort();
        for (const reader of readers) reader.stop();
      });
      for (const reader of readers) void reader.start();
    },
    stop,
    has: key => sources.has(key),
    keys: () => [...sources.keys()],
    close() { for (const key of [...sources.keys()]) stop(key); },
  };
};
