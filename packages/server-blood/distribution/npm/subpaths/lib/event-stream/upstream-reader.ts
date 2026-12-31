import { binding } from '../../native.js';
import { withoutBodyTimeout } from '../shared/request-timeout.js';
import { parseSseEventEnvelope } from './protocol.js';
import type { UpstreamReaderOptions, UpstreamResponse, createUpstreamSseReader as Create } from '../../../contracts/lib/event-stream/upstream-reader.js';

export const DEFAULT_UPSTREAM_STALL_TIMEOUT_MS = 20000;
export const UPSTREAM_STALL_TIMEOUT_CONCURRENT_MS = 60000;
export const DEFAULT_UPSTREAM_RECONNECT_DELAY_MS = 250;
export const DEFAULT_UPSTREAM_MAX_EVENT_BYTES = 16777216;

class SseFramingError extends Error {
  constructor(readonly code: string, message: string) { super(message); }
}
const checkSize = binding<(limit: number, size: number, error: typeof SseFramingError) => void>('core.streamSize');
const delay = binding<(value: number | ((failures: number) => number), failures?: number, max?: number, multiplier?: number) =>
  number>('core.streamDelay');
type StreamState = { lastEventId: string; failures: number };
const accept = binding<(state: StreamState, text: string, parse: UpstreamReaderOptions['parseBlock'], emit: UpstreamReaderOptions['onEvent'],
  trailing: boolean, error: typeof SseFramingError) => void>('core.streamEnvelope');
const failure = binding<(state: StreamState, action: 'unavailable' | 'stalled' | 'eof' | 'connected' | 'error') => void>('core.streamFailure');

function framer(limit: number, live: () => boolean, emit: (block: string, trailing: boolean) => void) {
  const decoder = new TextDecoder();
  let storage = Buffer.alloc(0);
  let length = 0;
  let prefix = Buffer.alloc(0);
  function append(bytes: Buffer) {
    if (!bytes.length) return;
    const end = length + bytes.length;
    checkSize(limit, end, SseFramingError);
    if (end > storage.length) {
      const next = Buffer.alloc(Math.max(4096, end, storage.length * 2));
      storage.copy(next, 0, 0, length);
      storage = next;
    }
    bytes.copy(storage, length);
    length = end;
  }
  function take(suffix?: Buffer) {
    const body = storage.subarray(0, length);
    const bytes = suffix?.length ? Buffer.concat([body, suffix]) : body;
    length = 0;
    return decoder.decode(bytes).replace(/\r\n/g, '\n');
  }
  return {
    push(value: Uint8Array) {
      const bytes = prefix.length ? Buffer.concat([prefix, value]) : Buffer.from(value);
      const text = bytes.toString('latin1');
      let offset = 0;
      for (const match of text.matchAll(/\r?\n\r?\n/g)) {
        if (!live()) return;
        append(bytes.subarray(offset, match.index));
        offset = match.index + match[0].length;
        emit(take(), false);
      }
      if (!live()) return;
      const tail = text.slice(Math.max(offset, text.length - 3));
      const remaining = /(?:\r?\n\r?|\r)$/.exec(tail)?.[0].length ?? 0;
      const end = bytes.length - remaining;
      append(bytes.subarray(offset, end));
      prefix = Buffer.concat([bytes.subarray(end)]);
    },
    end() {
      const block = take(prefix).trim();
      if (block) emit(block, true);
    },
  };
}

export const createUpstreamSseReader: typeof Create = ({
  buildUrl, getHeaders = () => ({}), fetchImpl = fetch, parseBlock = parseSseEventEnvelope, signal,
  initialLastEventId = '', stallTimeoutMs = DEFAULT_UPSTREAM_STALL_TIMEOUT_MS, reconnectDelayMs = DEFAULT_UPSTREAM_RECONNECT_DELAY_MS,
  reconnectMaxDelayMs = 5000, reconnectBackoffMultiplier = 2, maxEventBytes = DEFAULT_UPSTREAM_MAX_EVENT_BYTES,
  setTimeoutImpl = globalThis.setTimeout, onEvent, onConnect, onDisconnect, onError,
}) => {
  const state = { lastEventId: initialLastEventId, failures: 0 };
  let running: Promise<void> | undefined;
  let active: AbortController | undefined;
  let stopped = false;
  const live = () => !stopped && !signal?.aborted;
  function stop() {
    stopped = true;
    signal?.removeEventListener('abort', stop);
    active?.abort();
  }
  function reconnect() {
    const ms = delay(reconnectDelayMs, state.failures, reconnectMaxDelayMs, reconnectBackoffMultiplier);
    if (signal?.aborted) return Promise.resolve();
    return new Promise<void>(resolve => {
      function finish() { signal?.removeEventListener('abort', abort); resolve(); }
      const timer = setTimeoutImpl(finish, Math.max(0, ms));
      function abort() { clearTimeout(timer); finish(); }
      signal?.addEventListener('abort', abort, { once: true });
    });
  }
  async function run() {
    while (live()) {
      const controller = new AbortController();
      active = controller;
      const abort = () => controller.abort();
      signal?.addEventListener('abort', abort, { once: true });
      let stall: NodeJS.Timeout | undefined;
      let stalled = false;
      function arm() {
        clearTimeout(stall);
        const ms = delay(stallTimeoutMs);
        if (ms > 0) stall = setTimeout(() => { stalled = true; abort(); }, ms);
      }
      let response: UpstreamResponse | undefined;
      let reader: ReadableStreamDefaultReader<Uint8Array> | import('node:stream/web').ReadableStreamDefaultReader<Uint8Array> | undefined;
      try {
        const url = buildUrl();
        const resume = Object.fromEntries(state.lastEventId ? [['Last-Event-ID', state.lastEventId]] : []);
        const headers = { Accept: 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', ...getHeaders(), ...resume };
        const init = { headers, signal: controller.signal };
        const result = await fetchImpl(url.toString(), delay(stallTimeoutMs) > 0 ? withoutBodyTimeout(init) : init);
        if (!result?.ok || !result.body) {
          failure(state, 'unavailable');
          onError?.({ type: 'upstream_unavailable', status: result?.status ?? 0, response: result });
          await result?.body?.cancel().catch(() => undefined);
          await reconnect();
          continue;
        }
        response = result;
        onConnect?.({ response, lastEventId: state.lastEventId });
        const stream = framer(maxEventBytes, live, (text, trailing) => accept(state, text, parseBlock, onEvent, trailing, SseFramingError));
        reader = result.body.getReader();
        arm();
        while (live()) {
          const { value, done } = await reader.read();
          if (done) break;
          arm();
          if (value?.byteLength) stream.push(value);
        }
        if (live()) {
          stream.end();
          failure(state, 'eof');
        }
      } catch (error) {
        if (stalled) failure(state, 'stalled');
        else if (live()) {
          failure(state, response && !(error instanceof SseFramingError) ? 'connected' : 'error');
          onError?.({ type: 'stream_error', error });
        }
      } finally {
        clearTimeout(stall);
        signal?.removeEventListener('abort', abort);
        active = undefined;
        await (reader ?? response?.body)?.cancel().catch(() => undefined);
        onDisconnect?.({ reason: stalled ? 'upstream_stalled' : live() ? 'closed' : 'stopped' });
      }
      if (live()) await reconnect();
    }
  }
  return {
    start() {
      if (!running) {
        if (!signal?.aborted) signal?.addEventListener('abort', stop, { once: true });
        stopped = false;
        running = run().finally(() => { signal?.removeEventListener('abort', stop); running = undefined; });
      }
      return running;
    },
    stop,
    getLastEventId: () => state.lastEventId,
  };
};
