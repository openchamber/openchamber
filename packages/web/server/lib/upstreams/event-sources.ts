import type { IncomingHttpHeaders, OutgoingHttpHeaders } from 'node:http';
import { Readable } from 'node:stream';

import { z } from 'zod';

import { createUpstreamSseReader } from '../event-stream/upstream-reader.js';
import type { JsonValue, TimeoutMs } from '../event-stream/contracts.js';
import type { UpstreamError, UpstreamFetch } from '../event-stream/upstream-reader.js';

type Reader = ReturnType<typeof createUpstreamSseReader>;

export interface UpstreamEventAnswer {
  statusCode: number;
  headers: IncomingHttpHeaders;
  body: Readable;
}

export type UpstreamEventRequest = (key: string, request: { path: string; headers: OutgoingHttpHeaders; timeoutMs?: number }) => Promise<UpstreamEventAnswer>;

export interface UpstreamControlHooks {
  path: string;
  onConnect(key: string, isCurrent: () => boolean): void;
  onEvent(key: string, payload: JsonValue): void;
  onDisconnect?(key: string): void;
}

export interface UpstreamEventSourcesOptions {
  logTag: string;
  describe: (key: string) => string;
  request: UpstreamEventRequest;
  eventPath: string;
  statusPath: string;
  onConnect(key: string, wasReady: boolean): void;
  onDisconnect(key: string): void;
  onEvent(key: string, payload: JsonValue): void;
  onStatus(key: string, payload: JsonValue, sessionId: string, status: string, readStartedAt: number): void;
  onPending?(key: string, pending: UpstreamPending, readStartedAt: number): void;
  control?: UpstreamControlHooks | null;
  errorCodeOf: <Cause>(error: Cause) => string | null;
  logger?: { warn?: (message: string) => void };
  stallTimeoutMs?: TimeoutMs | undefined;
  stateStallTimeoutMs?: TimeoutMs | undefined;
}

interface Source {
  failures: number;
  everConnected: boolean;
  reader: Reader | null;
  controller: AbortController;
  stateReaders: Reader[];
}

const STATUS_TIMEOUT_MS = 10_000;
const MAX_STATUS_BYTES = 4 * 1024 * 1024;
const STATUS_RETRY_DELAYS_MS = [250, 500];

const RECONNECT_BASE_MS = 1_000;
export const RECONNECT_CAP_MS = 60_000;
export const reconnectDelayAfter = (failures: number) => Math.min(RECONNECT_CAP_MS, RECONNECT_BASE_MS * 2 ** Math.max(0, failures - 1));

const liveStatusSchema = z.object({ status: z.enum(['busy', 'idle']) });
const requestSchema = z.record(z.string(), z.json());
const pendingSchema = z.record(z.string(), z.object({ permissions: z.array(requestSchema).default([]), forms: z.array(requestSchema).default([]) }));
const statusSchema = z.object({
  sessions: z.record(z.string(), z.unknown()).default({}),
  pending: pendingSchema.optional().catch(undefined),
  complete: z.boolean().optional(),
}).passthrough();

export type UpstreamPending = z.infer<typeof pendingSchema>;

export const readCappedText = (body: Readable, cap: number) => new Promise<string>((resolve, reject) => {
  const chunks: Buffer[] = [];
  let size = 0;
  body.on('data', (chunk: Buffer | string) => {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += bytes.length;
    if (size > cap) {
      body.destroy();
      reject(new Error(`the answer exceeds ${cap} bytes`));
      return;
    }
    chunks.push(bytes);
  });
  body.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
  body.on('error', reject);
});

export function createUpstreamEventSources({ logTag, describe, request, eventPath, statusPath, onConnect, onDisconnect, onEvent, onStatus, onPending, control = null, errorCodeOf, logger = console, stallTimeoutMs, stateStallTimeoutMs }: UpstreamEventSourcesOptions) {
  const sources = new Map<string, Source>();
  const summary = <Cause>(error: Cause) => errorCodeOf(error) ?? (error instanceof Error ? error.message : String(error));

  const seedStatus = async (key: string, isCurrent: () => boolean) => {
    const readStartedAt = Date.now();
    const response = await request(key, { path: statusPath, headers: { accept: 'application/json' }, timeoutMs: STATUS_TIMEOUT_MS });
    if (response.statusCode !== 200) {
      response.body.resume();
      throw new Error(`status ${response.statusCode}`);
    }
    const parsed = statusSchema.safeParse(JSON.parse(await readCappedText(response.body, MAX_STATUS_BYTES)));
    if (!isCurrent() || !parsed.success) return;
    if (onPending && parsed.data.complete === false) throw new Error('status snapshot is incomplete');
    for (const [sessionID, state] of Object.entries(parsed.data.sessions)) {
      const live = liveStatusSchema.safeParse(state);
      if (!live.success) continue;
      onStatus(key, { type: 'session.status', data: { sessionID, status: { type: live.data.status } } }, sessionID, live.data.status, readStartedAt);
    }
    if (parsed.data.pending) onPending?.(key, parsed.data.pending, readStartedAt);
  };

  const seedStatusWithRetry = async (key: string, isCurrent: () => boolean) => {
    for (let attempt = 0; isCurrent(); attempt += 1) {
      try {
        await seedStatus(key, isCurrent);
        return;
      } catch (error) {
        if (!isCurrent()) return;
        const delay = STATUS_RETRY_DELAYS_MS[attempt];
        if (delay === undefined) {
          logger.warn?.(`${logTag} could not read the status of ${describe(key)}: ${summary(error)}`);
          return;
        }
        await new Promise<void>((resolve) => setTimeout(resolve, delay));
      }
    }
  };

  const fetchInside = (key: string, path: string): UpstreamFetch => async (_url, { headers, signal }) => {
    const response = await request(key, { path, headers });
    const stop = () => response.body.destroy();
    if (signal?.aborted) { stop(); throw new Error('aborted'); }
    signal?.addEventListener('abort', stop, { once: true });
    const contentType = String(response.headers['content-type'] ?? '');
    const ok = response.statusCode === 200 && contentType.includes('text/event-stream');
    return { ok, status: response.statusCode, body: ok ? Readable.toWeb(response.body) : null };
  };

  const describeError = (error: UpstreamError) => `${error?.type ?? 'error'} ${'status' in error ? error.status : errorCodeOf(error.error) ?? ''}`.trim();

  const startStateReader = (key: string, signal: AbortSignal, hooks: UpstreamControlHooks) => {
    const state = { failures: 0 };
    const reader = createUpstreamSseReader({
      signal,
      fetchImpl: fetchInside(key, hooks.path),
      stallTimeoutMs: stateStallTimeoutMs,
      reconnectDelayMs: () => reconnectDelayAfter(state.failures),
      buildUrl: () => new URL(`http://upstream${hooks.path}`),
      onConnect() {
        state.failures = 0;
        hooks.onConnect(key, () => !signal.aborted);
      },
      onDisconnect() {
        state.failures += 1;
        hooks.onDisconnect?.(key);
      },
      onEvent({ payload }) { hooks.onEvent(key, payload); },
      onError(error) {
        if (signal.aborted) return;
        logger.warn?.(`${logTag} stream ${hooks.path} of ${describe(key)}: ${describeError(error)}`);
      },
    });
    void reader.start();
    return reader;
  };

  const start = (key: string) => {
    if (sources.has(key)) return;
    const controller = new AbortController();
    const source: Source = { failures: 0, everConnected: false, reader: null, controller, stateReaders: [] };
    let connection = 0;
    source.reader = createUpstreamSseReader({
      signal: controller.signal,
      fetchImpl: fetchInside(key, eventPath),
      stallTimeoutMs,
      reconnectDelayMs: () => reconnectDelayAfter(source.failures),
      buildUrl: () => new URL(`http://upstream${eventPath}`),
      onConnect() {
        source.failures = 0;
        const wasReady = source.everConnected;
        source.everConnected = true;
        onConnect(key, wasReady);
        const connected = ++connection;
        void seedStatusWithRetry(key, () => !controller.signal.aborted && connected === connection);
      },
      onDisconnect({ reason }) {
        connection += 1;
        source.failures += 1;
        if (source.everConnected && reason !== 'stopped') onDisconnect(key);
      },
      onEvent({ payload }) { onEvent(key, payload); },
      onError(error) {
        if (controller.signal.aborted) return;
        logger.warn?.(`${logTag} event stream of ${describe(key)}: ${describeError(error)}`);
      },
    });
    if (control) source.stateReaders.push(startStateReader(key, controller.signal, control));
    sources.set(key, source);
    void source.reader.start();
  };

  const stop = (key: string) => {
    const source = sources.get(key);
    if (!source) return false;
    sources.delete(key);
    source.controller.abort();
    source.reader?.stop();
    for (const reader of source.stateReaders) reader.stop();
    return true;
  };

  return {
    start,
    stop,
    has: (key: string) => sources.has(key),
    keys: () => [...sources.keys()],
    close() {
      for (const key of Array.from(sources.keys())) stop(key);
    },
  };
}

export type UpstreamEventSources = ReturnType<typeof createUpstreamEventSources>;
