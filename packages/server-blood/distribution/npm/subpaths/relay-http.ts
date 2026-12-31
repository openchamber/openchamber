import { Readable, pipeline } from 'node:stream';
import { createGzip } from 'node:zlib';
import { binding } from './native.js';
import { BROWSER_ONLY_RESPONSE_HEADERS, EVENT_STREAM_CONTENT_TYPE, JSON_CONTENT_TYPE, TUNNEL_REUSE_HEADER,
  deflateStream, readReusableBody, wholeBody } from './lib/relay/compact-channel.js';
import { DEFLATED_STREAM_ENCODING } from './lib/relay/stream-deflate.js';
import { relayProofHeaders } from './lib/relay/provenance.js';
import type { createKnownChunks } from './lib/relay/body-chunks.js';
import type { createRequestHeadReader } from './lib/relay/compact-channel.js';

type Head = ReturnType<ReturnType<typeof createRequestHeadReader>['read']>;
type Bytes = Uint8Array<ArrayBuffer>;
type Body = Buffer<ArrayBuffer> | ReadableStream<Bytes> | null;
const filter = binding<(pairs: [string, unknown][], response: boolean, compact: boolean, browser: Set<string>, invalid: RegExp) =>
  [string, string][]>('account.loopbackHeaders');
const compression = /^(?:application\/(?:json|[\w.+-]+\+json|javascript|xml|[\w.+-]+\+xml)|text\/(?!event-stream)[\w.+-]+|image\/svg\+xml)\s*(?:;|$)/i;
const encoding = 'x-openchamber-tunnel-content-encoding';
export const ingress = (id: string, origin: string) => ({ 'x-openchamber-relay-connection': id, ...relayProofHeaders(), origin });
export function relayRequest(connection: string, compact: boolean, origin: string, pathname: string, head: Head,
  body: Body, signal: AbortSignal) {
  const headers = Object.fromEntries(filter(Object.entries(head.headers), false, compact, BROWSER_ONLY_RESPONSE_HEADERS, /[\r\n]/));
  const options: RequestInit & { duplex?: 'half' } = {
    method: head.method.toUpperCase(), headers: { ...headers, ...ingress(connection, origin), 'accept-encoding': 'identity' },
    signal, body, redirect: 'manual', duplex: body ? 'half' : undefined,
  };
  return fetch(`${origin}${pathname}${head.query ? `?${head.query}` : ''}`, options);
}
export async function relayResponse(response: Response, head: Head, compact: boolean, known: ReturnType<typeof createKnownChunks>,
  signal: AbortSignal, wait: (ms: number) => void) {
  const headers = Object.fromEntries(filter(Array.from(response.headers), true, compact, BROWSER_ONLY_RESPONSE_HEADERS, /[\r\n]/));
  const mime = response.headers.get('content-type') ?? '';
  const reusable = compact && response.status === 200 && JSON_CONTENT_TYPE.test(mime) && Object.hasOwn(head.headers, TUNNEL_REUSE_HEADER);
  const saved = reusable && await readReusableBody(response);
  function gzip(stream: Readable) {
    headers[encoding] = 'gzip';
    return pipeline(stream, createGzip(), () => undefined);
  }
  if (saved) {
    const delta = saved.rest ? null : known.encode(saved.body);
    if (delta) headers[TUNNEL_REUSE_HEADER] = 'chunks';
    const stream = Readable.from(delta ? [delta] : wholeBody(saved));
    return { headers, body: (delta ?? saved.body).length >= 1024 ? gzip(stream) : stream };
  }
  const body = response.body;
  if (body && compact && EVENT_STREAM_CONTENT_TYPE.test(mime)) {
    headers[encoding] = DEFLATED_STREAM_ENCODING;
    return { headers, body: deflateStream(body, signal, wait) };
  }
  const accepts = Object.entries(head.headers).find(([name]) => name.toLowerCase() === 'x-openchamber-tunnel-accept-encoding')?.[1];
  const length = Number(response.headers.get('content-length'));
  if (body && head.method.toUpperCase() !== 'HEAD' && accepts === 'gzip' && compression.test(mime) && !(length > 0 && length < 1024)) {
    return { headers, body: gzip(Readable.from(body, { objectMode: false })) };
  }
  return { headers, body };
}
export function relayUpload(timeout: number, expected: boolean, forward: (body: Body) => void, fail: (message: string) => void) {
  const chunks: Bytes[] = [];
  let total = 0;
  let live: ReadableStreamDefaultController<Bytes> | undefined;
  let done = false;
  const timer = setTimeout(() => {
    done = true;
    fail('tunnel request body was not delivered in time');
  }, timeout).unref();
  return {
    enqueue(bytes: Bytes) {
      if (done) return;
      if (live) { live.enqueue(bytes); return; }
      total += bytes.length;
      chunks.push(bytes);
      if (total <= 512 * 1024) return;
      clearTimeout(timer);
      forward(new ReadableStream<Bytes>({ start(controller) {
        live = controller;
        for (const data of chunks) controller.enqueue(data);
        chunks.length = 0;
      } }));
    },
    close() {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (live) live.close();
      else if (expected && !chunks.length) fail('tunnel request body frames were lost');
      else forward(Buffer.concat(chunks));
    },
    error(error: Error) {
      done = true;
      clearTimeout(timer);
      live?.error(error);
    },
  };
}
