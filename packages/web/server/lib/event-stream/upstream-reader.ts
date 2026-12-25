import { parseSseEventEnvelope } from './protocol.js';
import { isJsonObject, isString } from './guards.js';
import { withoutBodyTimeout } from '../shared/request-timeout.js';
import type { JsonValue, SseEnvelope, TimeoutMs, UpstreamEvent } from './contracts.js';

export interface UpstreamResponse {
  ok: boolean;
  status: number;
  body: Response['body'] | import('node:stream/web').ReadableStream<Uint8Array>;
}
interface UpstreamHeaders extends Record<string, string> {
  Accept: string;
  'Cache-Control': string;
  Connection: string;
  'Last-Event-ID'?: string;
}
export type UpstreamFetch = (url: string, options: { headers: Record<string, string>; signal: AbortSignal }) => Promise<UpstreamResponse>;
export type UpstreamError =
  | { type: 'upstream_unavailable'; status: number; response: UpstreamResponse }
  | { type: 'stream_error'; error: unknown };
export interface UpstreamDisconnect {
  reason: 'upstream_stalled' | 'stopped' | 'closed';
}

export interface UpstreamReaderOptions {
  buildUrl: () => string | URL;
  getHeaders?: () => Record<string, string>;
  fetchImpl?: UpstreamFetch | undefined;
  parseBlock?: (block: string) => SseEnvelope | null;
  initialLastEventId?: string;
  signal?: AbortSignal;
  stallTimeoutMs?: TimeoutMs | undefined;
  reconnectDelayMs?: number | ((consecutiveFailures: number) => number) | undefined;
  reconnectMaxDelayMs?: number;
  reconnectBackoffMultiplier?: number;
  maxEventBytes?: number;
  setTimeoutImpl?: (callback: () => void, ms: number) => ReturnType<typeof setTimeout>;
  onEvent?: (event: UpstreamEvent) => void;
  onConnect?: (connection: { response: UpstreamResponse; lastEventId: string }) => void;
  onDisconnect?: (status: UpstreamDisconnect) => void;
  onError?: (error: UpstreamError) => void;
}

const isTimeoutProvider = (value: TimeoutMs): value is () => number => typeof value === 'function';

export const DEFAULT_UPSTREAM_STALL_TIMEOUT_MS = 20_000;
export const UPSTREAM_STALL_TIMEOUT_CONCURRENT_MS = DEFAULT_UPSTREAM_STALL_TIMEOUT_MS * 3;
export const DEFAULT_UPSTREAM_RECONNECT_DELAY_MS = 250;
export const DEFAULT_UPSTREAM_MAX_EVENT_BYTES = 16 * 1024 * 1024;
const DEFAULT_UPSTREAM_RECONNECT_MAX_DELAY_MS = 5_000;
const DEFAULT_UPSTREAM_RECONNECT_BACKOFF_MULTIPLIER = 2;
const INITIAL_RECONNECT_DELAY_MS = 0;
const LF = 0x0a;
const CR = 0x0d;
const INITIAL_PENDING_BUFFER_BYTES = 4096;
const MAX_DELIMITER_PREFIX_BYTES = 3;

type TrailingBreakState = 'none' | 'cr' | 'lf' | 'lf_cr';

type DelimiterScanResult =
  | { found: true; blockEnd: number; nextOffset: number; trimPending: number }
  | { found: false; state: TrailingBreakState; delimLen: number };

const GREETING_EVENT_TYPES = new Set(['server.connected', 'openchamber:event-stream-ready']);

class SseFramingError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

const isGreeting = (payload: JsonValue) => (
  isJsonObject(payload) && isString(payload.type) && GREETING_EVENT_TYPES.has(payload.type)
);

function resolveMaxEventBytes(value: number) {
  return Number.isFinite(value) && value >= 1 ? Math.floor(value) : DEFAULT_UPSTREAM_MAX_EVENT_BYTES;
}

function isSseCommentOnly(block: string) {
  for (const line of block.split('\n')) {
    if (line.length > 0 && !line.startsWith(':')) {
      return false;
    }
  }
  return true;
}

function findNextEventDelimiter(
  chunk: Uint8Array,
  offset: number,
  prevState: TrailingBreakState,
  prevDelimLen: number,
): DelimiterScanResult {
  const len = chunk.byteLength;
  let scanFrom = offset;

  if (prevState === 'lf') {
    if (chunk[offset] === LF) {
      return { found: true, blockEnd: offset, nextOffset: offset + 1, trimPending: prevDelimLen };
    }
    if (chunk[offset] === CR) {
      if (offset + 1 < len && chunk[offset + 1] === LF) {
        return { found: true, blockEnd: offset, nextOffset: offset + 2, trimPending: prevDelimLen };
      }
      if (offset + 1 === len) {
        return { found: false, state: 'lf_cr', delimLen: prevDelimLen + 1 };
      }
      scanFrom = offset + 1;
    }
  } else if (prevState === 'lf_cr') {
    if (chunk[offset] === LF) {
      return { found: true, blockEnd: offset, nextOffset: offset + 1, trimPending: prevDelimLen };
    }
  } else if (prevState === 'cr' && chunk[offset] === LF) {
    if (offset + 1 < len && chunk[offset + 1] === LF) {
      return { found: true, blockEnd: offset, nextOffset: offset + 2, trimPending: 1 };
    }
    if (offset + 2 < len && chunk[offset + 1] === CR && chunk[offset + 2] === LF) {
      return { found: true, blockEnd: offset, nextOffset: offset + 3, trimPending: 1 };
    }
    if (offset + 1 === len) {
      return { found: false, state: 'lf', delimLen: 2 };
    }
    if (offset + 2 === len && chunk[offset + 1] === CR) {
      return { found: false, state: 'lf_cr', delimLen: 3 };
    }
    scanFrom = offset + 1;
  }

  let pos = chunk.indexOf(LF, scanFrom);
  while (pos !== -1) {
    const firstStart = pos > offset && chunk[pos - 1] === CR ? pos - 1 : pos;
    if (pos + 1 < len && chunk[pos + 1] === LF) {
      return { found: true, blockEnd: firstStart, nextOffset: pos + 2, trimPending: 0 };
    }
    if (pos + 2 < len && chunk[pos + 1] === CR && chunk[pos + 2] === LF) {
      return { found: true, blockEnd: firstStart, nextOffset: pos + 3, trimPending: 0 };
    }
    pos = chunk.indexOf(LF, pos + 1);
  }

  if (chunk[len - 1] === LF) {
    return {
      found: false,
      state: 'lf',
      delimLen: len - 2 >= offset && chunk[len - 2] === CR ? 2 : 1,
    };
  }
  if (chunk[len - 1] === CR) {
    if (len - 2 >= offset && chunk[len - 2] === LF) {
      return {
        found: false,
        state: 'lf_cr',
        delimLen: len - 3 >= offset && chunk[len - 3] === CR ? 3 : 2,
      };
    }
    return { found: false, state: 'cr', delimLen: 1 };
  }
  return { found: false, state: 'none', delimLen: 0 };
}

function createSseEventFramer(eventByteLimit: number) {
  const decoder = new TextDecoder();
  let buf: Uint8Array | null = null;
  let len = 0;
  let trailingState: TrailingBreakState = 'none';
  let trailingDelimLen = 0;

  const clear = () => {
    buf = null;
    len = 0;
    trailingState = 'none';
    trailingDelimLen = 0;
  };

  const append = (bytes: Uint8Array, nextLen: number) => {
    const maxCapacity = eventByteLimit + MAX_DELIMITER_PREFIX_BYTES;
    if (!buf) {
      buf = new Uint8Array(Math.min(maxCapacity, Math.max(INITIAL_PENDING_BUFFER_BYTES, nextLen)));
    } else if (nextLen > buf.byteLength) {
      const grown = new Uint8Array(Math.min(maxCapacity, Math.max(nextLen, buf.byteLength * 2)));
      grown.set(buf.subarray(0, len), 0);
      buf = grown;
    }
    buf.set(bytes, len);
    len = nextLen;
  };

  const decodeCompleted = (chunk: Uint8Array, offset: number, blockEnd: number, trimPending: number) => {
    const keepFromPending = len - trimPending;
    const tailLen = blockEnd - offset;
    const totalBytes = keepFromPending + tailLen;
    if (totalBytes > eventByteLimit) {
      clear();
      throw new SseFramingError(
        'ERR_SSE_EVENT_TOO_LARGE',
        `Upstream SSE event exceeded ${eventByteLimit} bytes`,
      );
    }

    let blockBytes: Uint8Array;
    if (keepFromPending === 0) {
      blockBytes = chunk.subarray(offset, blockEnd);
    } else if (buf && tailLen === 0) {
      blockBytes = buf.subarray(0, keepFromPending);
    } else if (buf && totalBytes <= buf.byteLength) {
      buf.set(chunk.subarray(offset, blockEnd), keepFromPending);
      blockBytes = buf.subarray(0, totalBytes);
    } else {
      const combined = new Uint8Array(totalBytes);
      if (buf) {
        combined.set(buf.subarray(0, keepFromPending), 0);
      }
      if (tailLen > 0) {
        combined.set(chunk.subarray(offset, blockEnd), keepFromPending);
      }
      blockBytes = combined;
    }

    const block = decoder.decode(blockBytes).replace(/\r\n/g, '\n');
    clear();
    return block;
  };

  return {
    push(chunk: Uint8Array, shouldContinue: () => boolean, onBlock: (block: string) => void) {
      let offset = 0;
      while (offset < chunk.byteLength && shouldContinue()) {
        const scan = findNextEventDelimiter(chunk, offset, trailingState, trailingDelimLen);
        if (scan.found) {
          const block = decodeCompleted(chunk, offset, scan.blockEnd, scan.trimPending);
          offset = scan.nextOffset;
          onBlock(block);
          continue;
        }

        const nextLen = len + (chunk.byteLength - offset);
        if (nextLen - scan.delimLen > eventByteLimit) {
          clear();
          throw new SseFramingError(
            'ERR_SSE_EVENT_TOO_LARGE',
            `Upstream SSE event exceeded ${eventByteLimit} bytes`,
          );
        }

        append(chunk.subarray(offset), nextLen);
        trailingState = scan.state;
        trailingDelimLen = scan.delimLen;
        break;
      }
    },
    flushTrailing() {
      if (!buf || len === 0) {
        return '';
      }
      const trailing = decoder.decode(buf.subarray(0, len)).replace(/\r\n/g, '\n');
      clear();
      return trailing.trim();
    },
  };
}

function resolveReconnectDelay(consecutiveFailures: number, baseMs: number, maxMs: number, multiplier: number) {
  const safeBase = Number.isFinite(baseMs) && baseMs > 0 ? baseMs : 0;
  const safeMax = Number.isFinite(maxMs) && maxMs > 0 ? maxMs : DEFAULT_UPSTREAM_RECONNECT_MAX_DELAY_MS;
  const safeMultiplier = Number.isFinite(multiplier) && multiplier > 1 ? multiplier : DEFAULT_UPSTREAM_RECONNECT_BACKOFF_MULTIPLIER;
  if (safeBase <= 0) {
    return INITIAL_RECONNECT_DELAY_MS;
  }
  const exponent = Math.min(Math.max(consecutiveFailures - 1, 0), 30);
  const candidate = safeBase * Math.pow(safeMultiplier, exponent);
  return Math.min(candidate, safeMax);
}

function resolveTimeoutMs(value: TimeoutMs, fallback: number) {
  const resolved = isTimeoutProvider(value) ? value() : value;
  return Number.isFinite(resolved) ? resolved : fallback;
}

function waitForReconnectDelay(ms: number, signal: AbortSignal | undefined, setTimeoutImpl: (callback: () => void, ms: number) => ReturnType<typeof setTimeout> = globalThis.setTimeout) {
  if (signal?.aborted) {
    return Promise.resolve();
  }

  return new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', onAbort);
      resolve();
    };
    const timeout = setTimeoutImpl(finish, Math.max(0, ms));
    const onAbort = () => {
      clearTimeout(timeout);
      finish();
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function cancelResponseBody(response: UpstreamResponse) {
  if (response?.body) {
    await response.body.cancel().catch(() => {});
  }
}

export function createUpstreamSseReader({
  buildUrl,
  getHeaders = () => ({}),
  fetchImpl = fetch,
  parseBlock = parseSseEventEnvelope,
  initialLastEventId = '',
  signal,
  stallTimeoutMs = DEFAULT_UPSTREAM_STALL_TIMEOUT_MS,
  reconnectDelayMs = DEFAULT_UPSTREAM_RECONNECT_DELAY_MS,
  reconnectMaxDelayMs = DEFAULT_UPSTREAM_RECONNECT_MAX_DELAY_MS,
  reconnectBackoffMultiplier = DEFAULT_UPSTREAM_RECONNECT_BACKOFF_MULTIPLIER,
  maxEventBytes = DEFAULT_UPSTREAM_MAX_EVENT_BYTES,
  setTimeoutImpl = globalThis.setTimeout,
  onEvent,
  onConnect,
  onDisconnect,
  onError,
}: UpstreamReaderOptions) {
  let running: Promise<void> | null = null;
  let stopped = false;
  let activeController: AbortController | null = null;
  let lastEventId = initialLastEventId;
  let stopListenerAttached = false;
  let consecutiveReconnectFailures = 0;
  const eventByteLimit = resolveMaxEventBytes(maxEventBytes);
  const nextReconnectDelay = () => (reconnectDelayMs instanceof Function
    ? resolveTimeoutMs(reconnectDelayMs(consecutiveReconnectFailures), DEFAULT_UPSTREAM_RECONNECT_DELAY_MS)
    : resolveReconnectDelay(consecutiveReconnectFailures, reconnectDelayMs, reconnectMaxDelayMs, reconnectBackoffMultiplier));

  function detachStopListener() {
    if (!stopListenerAttached) return;
    signal?.removeEventListener('abort', stop);
    stopListenerAttached = false;
  }

  function attachStopListener() {
    if (!signal || signal.aborted || stopListenerAttached) return;
    signal.addEventListener('abort', stop, { once: true });
    stopListenerAttached = true;
  }

  function stop() {
    stopped = true;
    detachStopListener();
    if (activeController && !activeController.signal.aborted) {
      activeController.abort();
    }
  }

  const start = () => {
    if (running) {
      return running;
    }

    attachStopListener();
    stopped = false;
    running = (async () => {
      while (!stopped && !signal?.aborted) {
        const controller = new AbortController();
        activeController = controller;
        const abortActive = () => controller.abort();
        signal?.addEventListener('abort', abortActive, { once: true });

        let abortReason: UpstreamDisconnect['reason'] | null = null;
        let stallTimer: ReturnType<typeof setTimeout> | null = null;
        const clearStallTimer = () => {
          if (stallTimer) {
            clearTimeout(stallTimer);
            stallTimer = null;
          }
        };
        const resetStallTimer = () => {
          clearStallTimer();
          const currentStallTimeoutMs = resolveTimeoutMs(stallTimeoutMs, DEFAULT_UPSTREAM_STALL_TIMEOUT_MS);
          if (currentStallTimeoutMs <= 0) {
            return;
          }

          stallTimer = setTimeout(() => {
            abortReason = 'upstream_stalled';
            controller.abort();
          }, currentStallTimeoutMs);
        };

        let response: UpstreamResponse | null = null;
        let reader: ReadableStreamDefaultReader<Uint8Array>
          | import('node:stream/web').ReadableStreamDefaultReader<Uint8Array>
          | null = null;

        try {
          const url = buildUrl();
          const headers: UpstreamHeaders = {
            Accept: 'text/event-stream',
            'Cache-Control': 'no-cache',
            Connection: 'keep-alive',
            ...getHeaders(),
          };
          if (lastEventId) {
            headers['Last-Event-ID'] = lastEventId;
          }

          const request = { headers, signal: controller.signal };
          const stallTimerGuardsBody = resolveTimeoutMs(stallTimeoutMs, DEFAULT_UPSTREAM_STALL_TIMEOUT_MS) > 0;
          const fetchedResponse = await fetchImpl(
            url.toString(),
            stallTimerGuardsBody ? withoutBodyTimeout(request) : request,
          );

          if (!fetchedResponse?.ok || !fetchedResponse.body) {
            consecutiveReconnectFailures += 1;
            onError?.({
              type: 'upstream_unavailable',
              status: fetchedResponse?.status ?? 0,
              response: fetchedResponse,
            });
            await cancelResponseBody(fetchedResponse);
            await waitForReconnectDelay(nextReconnectDelay(), signal, setTimeoutImpl);
            continue;
          }

          response = fetchedResponse;
          onConnect?.({ response, lastEventId });

          const framer = createSseEventFramer(eventByteLimit);
          reader = fetchedResponse.body.getReader();

          const handleBlock = (block: string) => {
            const envelope = parseBlock(block);
            if (!envelope) {
              return false;
            }
            if (!envelope.payload) {
              return true;
            }
            if (!isGreeting(envelope.payload)) {
              consecutiveReconnectFailures = 0;
            }
            if (envelope.eventId && envelope.eventId.length > 0) {
              lastEventId = envelope.eventId;
            }
            onEvent?.({
              block,
              envelope,
              payload: envelope.payload,
              eventId: envelope.eventId,
              directory: envelope.directory,
            });
            return true;
          };

          resetStallTimer();

          while (!stopped && !signal?.aborted) {
            const { value, done } = await reader.read();
            if (done) {
              break;
            }

            resetStallTimer();
            if (!value || value.byteLength === 0) {
              continue;
            }

            framer.push(value, () => !stopped && !signal?.aborted, handleBlock);
          }

          if (!stopped && !signal?.aborted) {
            const block = framer.flushTrailing();
            if (block.length > 0) {
              const parsed = handleBlock(block);
              if (!parsed && !isSseCommentOnly(block)) {
                throw new SseFramingError(
                  'ERR_SSE_INCOMPLETE_EVENT',
                  'Upstream SSE stream closed with an incomplete event',
                );
              }
            }
            consecutiveReconnectFailures = 0;
          }
        } catch (error) {
          if (abortReason === 'upstream_stalled') {
            consecutiveReconnectFailures = 0;
          } else if (!stopped && !signal?.aborted) {
            if (response && !(error instanceof SseFramingError)) {
              consecutiveReconnectFailures = 0;
            }
            consecutiveReconnectFailures += 1;
            onError?.({
              type: 'stream_error',
              error,
            });
          }
        } finally {
          clearStallTimer();
          signal?.removeEventListener('abort', abortActive);
          if (activeController === controller) {
            activeController = null;
          }
          if (reader) {
            await reader.cancel().catch(() => {});
          } else if (response) {
            await cancelResponseBody(response);
          }
          onDisconnect?.({ reason: abortReason ?? (stopped || signal?.aborted ? 'stopped' : 'closed') });
        }

        if (!stopped && !signal?.aborted) {
          await waitForReconnectDelay(nextReconnectDelay(), signal, setTimeoutImpl);
        }
      }
    })().finally(() => {
      detachStopListener();
      running = null;
    });

    return running;
  };

  return {
    start,
    stop,
    getLastEventId() {
      return lastEventId;
    },
  };
}
