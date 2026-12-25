import { HEARTBEAT_WAIT_MS } from './downstream-scheduler.js';
import { createStreamDeflater } from './stream-deflate.js';
import { decodeJsonPayload } from './tunnel-codec.js';

export const TUNNEL_REUSE_HEADER = 'x-openchamber-tunnel-reuse';
const MAX_HEADER_SETS = 256;
const MAX_REUSED_BODY_BYTES = 8 * 1024 * 1024;
const HEARTBEAT_MAX_BYTES = 256;
export const JSON_CONTENT_TYPE = /^application\/(?:[\w.+-]+\+)?json\s*(?:;|$)/i;
export const EVENT_STREAM_CONTENT_TYPE = /^text\/event-stream\s*(?:;|$)/i;
export const EVENT_WS_PATH = /^\/api\/(?:spaces\/[0-9a-f]{12}\/)?(?:global\/)?event\/ws$/;
export const BROWSER_ONLY_RESPONSE_HEADERS = new Set([
  'access-control-allow-credentials',
  'access-control-allow-headers',
  'access-control-allow-methods',
  'access-control-allow-origin',
  'access-control-expose-headers',
  'access-control-max-age',
  'content-security-policy',
  'date',
  'referrer-policy',
  'set-cookie',
  'vary',
  'x-accel-buffering',
  'x-content-type-options',
  'x-powered-by',
  'x-robots-tag',
]);

interface CompactRequestHead {
  method: string;
  path: string;
  query: string;
  headers?: object;
  headerSet?: unknown;
  extraHeaders?: object;
  hasBody?: unknown;
}

const isObject = (value: unknown): value is object => typeof value === 'object' && value !== null;
const isCompactRequestHead = (parsed: unknown): parsed is CompactRequestHead => (
  isObject(parsed)
  && 'method' in parsed && typeof parsed.method === 'string'
  && 'path' in parsed && typeof parsed.path === 'string'
  && 'query' in parsed && typeof parsed.query === 'string'
  && (!('headers' in parsed) || isObject(parsed.headers))
  && (!('extraHeaders' in parsed) || isObject(parsed.extraHeaders))
);
const isHeaderSet = (value: unknown): value is number => Number.isInteger(value) && Number(value) >= 0 && Number(value) < MAX_HEADER_SETS;

export const createRequestHeadReader = () => {
  const headerSets = new Map<number, object>();
  return {
    read(payload: Uint8Array) {
      const { headers: sent, headerSet, extraHeaders, ...head } = decodeJsonPayload(payload, isCompactRequestHead);
      if (sent && isHeaderSet(headerSet)) headerSets.set(headerSet, sent);
      const headers = sent ?? (isHeaderSet(headerSet) ? headerSets.get(headerSet) : undefined);
      if (!headers) throw new Error('unknown request header set');
      return { ...head, headers: { ...headers, ...extraHeaders } };
    },
  };
};

export const readReusableBody = async (response: Response) => {
  const pieces: Uint8Array[] = [];
  let bytes = 0;
  const reader = response.body?.getReader();
  if (!reader) return null;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return { body: Buffer.concat(pieces), rest: null };
    pieces.push(value);
    bytes += value.length;
    if (bytes > MAX_REUSED_BODY_BYTES) return { body: Buffer.concat(pieces), rest: reader };
  }
};

export async function* wholeBody(read: NonNullable<Awaited<ReturnType<typeof readReusableBody>>>) {
  yield read.body;
  for (;;) {
    const next = await read.rest?.read();
    if (!next || next.done) return;
    yield next.value;
  }
}

export const deflatedWaitMs = (plain: Uint8Array) => (
  plain.length <= HEARTBEAT_MAX_BYTES && Buffer.from(plain.buffer, plain.byteOffset, plain.byteLength).includes(':heartbeat')
    ? HEARTBEAT_WAIT_MS : 0
);

export async function* deflateStream(body: ReadableStream<Uint8Array<ArrayBuffer>>, signal: AbortSignal, onWait: (waitMs: number) => void) {
  const deflater = createStreamDeflater();
  const close = () => deflater.close();
  signal.addEventListener('abort', close, { once: true });
  try {
    for await (const chunk of body) {
      onWait(deflatedWaitMs(chunk));
      yield await deflater.flush(chunk);
    }
  } finally {
    signal.removeEventListener('abort', close);
    close();
  }
}
