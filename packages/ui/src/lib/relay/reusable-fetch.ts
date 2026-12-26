import { TUNNEL_REUSE_HEADER, TunnelFrameType } from './protocol';
import type { TunnelRequest } from './request-heads';
import { gzipped, isStorableResponse, responseKey, type KnownChunks } from './response-reuse';
import type { ResponseStore, StoredResponse } from './response-store';
import { encodeTunnelFrame } from './tunnel-codec';

const NOT_REUSABLE_HEADERS = ['if-none-match', 'if-modified-since', 'range', 'cache-control', 'pragma'];
const MAX_KEPT_BODY_BYTES = 2 * 1024 * 1024;

interface ReuseChannel {
  compact: boolean;
  knownChunks: KnownChunks;
  send(frame: Uint8Array): void;
}

export interface ExchangeHooks {
  prepare?(channel: ReuseChannel): Record<string, string>;
  onHead?(headers: Record<string, string>): void;
  onBody?(bytes: Uint8Array<ArrayBuffer>, gzip: boolean): void;
}

export interface BodyKeeper {
  add(piece: Uint8Array): void;
  finish(): void;
}

export const keepBody = (status: number, headers: Record<string, string>, gzip: boolean, onBody: ExchangeHooks['onBody']): BodyKeeper | null => {
  if (!onBody || headers[TUNNEL_REUSE_HEADER] || !isStorableResponse(status, headers)) return null;
  let pieces: Uint8Array[] = [];
  let total = 0;
  return {
    add(piece) {
      total += piece.length;
      if (total > MAX_KEPT_BODY_BYTES) pieces = [];
      else pieces.push(piece);
    },
    finish() {
      if (total > MAX_KEPT_BODY_BYTES) return;
      const bytes = new Uint8Array(total);
      let offset = 0;
      for (const piece of pieces) {
        bytes.set(piece, offset);
        offset += piece.length;
      }
      onBody(bytes, gzip);
    },
  };
};

export const isReusableRequest = (request: TunnelRequest): boolean => (
  request.method === 'GET'
  && request.body === null
  && !NOT_REUSABLE_HEADERS.some((name) => name in request.headers)
  && !(request.headers.accept ?? '').includes('text/event-stream')
);

const decodeWith = (chunks: KnownChunks, payload: Uint8Array) => chunks.decode(payload);

export const createReusableFetch = (
  responses: ResponseStore,
  exchange: (request: TunnelRequest, hooks?: ExchangeHooks) => Promise<Response>,
) => async (request: TunnelRequest): Promise<Response> => {
  const { path, query } = request;
  await responses.ready;
  const key = responseKey(path, query, request.headers);
  const stored = responses.find(key);
  const validated: StoredResponse | undefined = stored?.etag ? stored : undefined;
  let knownChunks: KnownChunks | null = null;
  let received: Record<string, string> = {};

  const save = (headers: Record<string, string>, bytes: Uint8Array<ArrayBuffer>, gzip: boolean): void => {
    void responses.save({ key, path, headers, bytes, gzip }).catch(() => undefined);
  };

  const keepAnswer: ExchangeHooks = {
    onHead(headers) { received = headers; },
    onBody(bytes, gzip) { save(received, bytes, gzip); },
  };

  const response = await exchange(request, {
    ...keepAnswer,
    prepare(channel) {
      const extra: Record<string, string> = {};
      if (validated?.etag) {
        extra['if-none-match'] = validated.etag;
        extra['cache-control'] = 'max-age=0';
      }
      if (!channel.compact) return extra;
      const { hashes, usable } = channel.knownChunks.announce(responses.sameRoute(path));
      if (hashes) channel.send(encodeTunnelFrame(TunnelFrameType.KnownChunks, 0, hashes));
      if (usable) {
        knownChunks = channel.knownChunks;
        extra[TUNNEL_REUSE_HEADER] = '1';
      }
      return extra;
    },
  });

  if (response.status === 304 && validated) {
    const body = await responses.read(validated);
    if (!body) {
      responses.drop(validated);
      return exchange(request, keepAnswer);
    }
    responses.touch(validated);
    return new Response(body, { status: 200, headers: { ...validated.headers, ...received } });
  }
  const chunks: KnownChunks | null = knownChunks;
  if (!received[TUNNEL_REUSE_HEADER] || chunks === null) return response;
  const { [TUNNEL_REUSE_HEADER]: _reused, ...headers } = received;
  const payload = new Uint8Array(await response.arrayBuffer());
  let body: Uint8Array<ArrayBuffer>;
  try {
    body = await decodeWith(chunks, payload);
  } catch {
    return exchange(request);
  }
  if (isStorableResponse(response.status, headers)) {
    void gzipped(body).then((bytes) => save(headers, bytes, true)).catch(() => undefined);
  }
  return new Response(body, { status: response.status, headers });
};
