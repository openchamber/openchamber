import { TunnelFrameType } from './protocol';
import { chunkPayload, encodeTunnelFrame } from './tunnel-codec';
import type {
  TunnelHttpResponsePayload,
  TunnelStreamAbortPayload,
  TunnelWsClosePayload,
  TunnelWsOpenedPayload,
} from './protocol';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isStringRecord = (value: unknown): value is Record<string, string> =>
  isRecord(value) && Object.values(value).every((entry) => typeof entry === 'string');

export const isHttpResponsePayload = (value: unknown): value is TunnelHttpResponsePayload =>
  isRecord(value) && typeof value.status === 'number' && isStringRecord(value.headers);

export const isStreamAbortPayload = (value: unknown): value is TunnelStreamAbortPayload =>
  isRecord(value) && typeof value.reason === 'string';

export const isWsClosePayload = (value: unknown): value is TunnelWsClosePayload =>
  isRecord(value) && typeof value.code === 'number' && typeof value.reason === 'string';

export const isWsOpenedPayload = (value: unknown): value is TunnelWsOpenedPayload => isRecord(value);

const ABSOLUTE_URL_PATTERN = /^[a-z][a-z\d+.-]*:\/\//i;

export const TUNNEL_PARSE_BASE = 'http://tunnel.invalid';

export const wsUrlToTunnelPath = (url: string): string => {
  try {
    const parsed = ABSOLUTE_URL_PATTERN.test(url) ? new URL(url) : new URL(url, TUNNEL_PARSE_BASE);
    return `${parsed.pathname}${parsed.search}`;
  } catch {
    return url;
  }
};

interface NormalizedTunnelRequest {
  method: string;
  path: string;
  query: string;
  headers: Record<string, string>;
  body: AsyncIterable<Uint8Array> | null;
  signal?: AbortSignal;
  onUploadProgress?: (loaded: number) => void;
}

interface UploadChannel {
  send(frame: Uint8Array): void;
  waitForUploadCapacity(stopped: () => boolean): Promise<void>;
}

const EMPTY_PAYLOAD = new Uint8Array(0);

export const sendTunnelRequestBody = async (
  request: NormalizedTunnelRequest, streamId: number, channel: UploadChannel, stopped: () => boolean,
): Promise<void> => {
  let uploaded = 0;
  if (request.body) {
    for await (const chunk of request.body) {
      if (stopped()) return;
      if (!chunk.byteLength) continue;
      for (const piece of chunkPayload(chunk)) {
        await channel.waitForUploadCapacity(stopped);
        if (stopped()) return;
        channel.send(encodeTunnelFrame(TunnelFrameType.HttpBody, streamId, piece));
        uploaded += piece.byteLength;
        request.onUploadProgress?.(uploaded);
      }
    }
    if (stopped()) return;
    if (!uploaded) channel.send(encodeTunnelFrame(TunnelFrameType.HttpBody, streamId, EMPTY_PAYLOAD));
  }
  if (!stopped()) channel.send(encodeTunnelFrame(TunnelFrameType.StreamEnd, streamId, EMPTY_PAYLOAD));
};

const singleChunk = (bytes: Uint8Array): AsyncIterable<Uint8Array> => ({
  async *[Symbol.asyncIterator]() {
    yield bytes;
  },
});

const streamChunks = (stream: ReadableStream<Uint8Array>): AsyncIterable<Uint8Array> => ({
  async *[Symbol.asyncIterator]() {
    const reader = stream.getReader();
    let complete = false;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) {
          complete = true;
          return;
        }
        if (value) yield value;
      }
    } finally {
      if (!complete) void reader.cancel().catch(() => undefined);
      reader.releaseLock();
    }
  },
});

const copyBytes = (view: ArrayBufferView): Uint8Array => {
  const copy = new Uint8Array(view.byteLength);
  copy.set(new Uint8Array(view.buffer, view.byteOffset, view.byteLength));
  return copy;
};

const resolveBody = async (
  body: BodyInit | ReadableStream<Uint8Array> | null,
): Promise<{ body: AsyncIterable<Uint8Array> | null; contentType?: string }> => {
  if (body === null || body === undefined) return { body: null };
  if (body instanceof ReadableStream) return { body: streamChunks(body) };
  if (body instanceof Blob) return { body: streamChunks(body.stream()), contentType: body.type || undefined };
  if (typeof body === 'string') return { body: singleChunk(new TextEncoder().encode(body)) };
  if (body instanceof ArrayBuffer) return { body: singleChunk(new Uint8Array(body.slice(0))) };
  if (ArrayBuffer.isView(body)) return { body: singleChunk(copyBytes(body)) };
  const probe = new Response(body);
  const contentType = probe.headers.get('content-type') ?? undefined;
  const bytes = new Uint8Array(await probe.arrayBuffer());
  return { body: singleChunk(bytes), contentType };
};

export type TunnelRequestInit = RequestInit & { onUploadProgress?: (loaded: number, total: number) => void };

export const normalizeTunnelRequest = async (
  input: string | URL | Request,
  init?: TunnelRequestInit,
): Promise<NormalizedTunnelRequest> => {
  let urlValue: string;
  const headers = new Headers();
  let method = 'GET';
  let bodySource: BodyInit | ReadableStream<Uint8Array> | null = null;
  let signal: AbortSignal | undefined;

  if (input instanceof Request) {
    urlValue = input.url;
    method = input.method;
    input.headers.forEach((value, key) => headers.set(key, value));
    signal = input.signal;
    bodySource = input.body;
  } else {
    urlValue = input.toString();
  }

  if (init) {
    if (init.method) method = init.method;
    if (init.headers) new Headers(init.headers).forEach((value, key) => headers.set(key, value));
    if (init.body !== undefined) bodySource = init.body;
    if (init.signal) signal = init.signal;
  }

  const url = ABSOLUTE_URL_PATTERN.test(urlValue) ? new URL(urlValue) : new URL(urlValue, TUNNEL_PARSE_BASE);
  const { body, contentType } = await resolveBody(bodySource);
  const total = bodySource instanceof Blob ? bodySource.size : undefined;
  const progress = init?.onUploadProgress;
  if (contentType && !headers.has('content-type')) headers.set('content-type', contentType);

  const headerRecord: Record<string, string> = {};
  headers.forEach((value, key) => {
    headerRecord[key] = value;
  });

  return {
    method: method.toUpperCase(),
    path: url.pathname,
    query: url.search.startsWith('?') ? url.search.slice(1) : url.search,
    headers: headerRecord,
    body,
    signal,
    onUploadProgress: total !== undefined && progress ? (loaded) => progress(loaded, total) : undefined,
  };
};
