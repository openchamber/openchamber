import { binding } from '../../native.js';
import { createStreamDeflater } from './stream-deflate.js';
import { decodeJsonPayload } from './tunnel-codec.js';
import type * as Compact from '../../../contracts/lib/relay/compact-channel.js';

export const TUNNEL_REUSE_HEADER = 'x-openchamber-tunnel-reuse';
export const JSON_CONTENT_TYPE = /^application\/(?:[\w.+-]+\+)?json\s*(?:;|$)/i;
export const EVENT_STREAM_CONTENT_TYPE = /^text\/event-stream\s*(?:;|$)/i;
export const EVENT_WS_PATH = /^\/api\/(?:spaces\/[0-9a-f]{12}\/)?(?:global\/)?event\/ws$/;
export const BROWSER_ONLY_RESPONSE_HEADERS = new Set([
  'access-control-allow-credentials', 'access-control-allow-headers', 'access-control-allow-methods',
  'access-control-allow-origin', 'access-control-expose-headers', 'access-control-max-age',
  'content-security-policy', 'date', 'referrer-policy', 'set-cookie', 'vary', 'x-accel-buffering',
  'x-content-type-options', 'x-powered-by', 'x-robots-tag',
]);
type Head = { method: string; path: string; query: string; headers?: object; extraHeaders?: object; headerSet?: unknown };
const shape = binding<(value: unknown) => value is Head>('account.compactShape');
const resolve = binding<(sets: Map<number, object>, id: unknown, sent?: Head['headers']) => Head['headers']>('account.compactHeaders');
const wait = binding<(plain: Buffer) => 0 | 250>('account.compactWait');
export const createRequestHeadReader: typeof Compact.createRequestHeadReader = () => {
  const sets = new Map<number, object>();
  return {
    read(payload) {
      const { headerSet, headers, extraHeaders, ...head } = decodeJsonPayload(payload, shape);
      const base = resolve(sets, headerSet, headers);
      if (!base) throw new Error('unknown request header set');
      return { ...head, headers: { ...base, ...extraHeaders } };
    },
  };
};
export const readReusableBody: typeof Compact.readReusableBody = async response => {
  const rest = response.body?.getReader();
  if (!rest) return null;
  const chunks: Uint8Array[] = [];
  let length = 0;
  while (length <= 8 * 1024 * 1024) {
    const piece = await rest.read();
    if (piece.done) return { body: Buffer.concat(chunks, length), rest: null };
    chunks.push(piece.value);
    length += piece.value.length;
  }
  return { body: Buffer.concat(chunks, length), rest };
};
export const wholeBody: typeof Compact.wholeBody = async function* ({ body, rest }) {
  yield body;
  while (rest) {
    const piece = await rest.read();
    if (piece.done) break;
    yield piece.value;
  }
};
export const deflatedWaitMs: typeof Compact.deflatedWaitMs = bytes => wait(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength));
export const deflateStream: typeof Compact.deflateStream = async function* (body, signal, onWait) {
  const stream = createStreamDeflater();
  const stop = () => stream.close();
  signal.addEventListener('abort', stop, { once: true });
  try {
    for await (const bytes of body) {
      onWait(deflatedWaitMs(bytes));
      yield await stream.flush(bytes);
    }
  } finally {
    signal.removeEventListener('abort', stop);
    stop();
  }
};
