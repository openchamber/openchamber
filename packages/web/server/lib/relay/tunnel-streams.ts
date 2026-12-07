import { createGunzip } from 'node:zlib';

import { z } from 'zod';

import {
  TunnelFrameType,
  chunkPayload,
  createFragmentAssembler,
  decodeJsonPayload,
  encodeFragmentedMessage,
  encodeJsonPayload,
  encodeTunnelFrame,
} from './tunnel-codec.js';

const TUNNEL_ACCEPT_ENCODING_HEADER = 'x-openchamber-tunnel-accept-encoding';
const TUNNEL_CONTENT_ENCODING_HEADER = 'x-openchamber-tunnel-content-encoding';
const TUNNEL_PARSE_BASE = 'http://tunnel.invalid';

const WS_CONNECTING = 0;
const WS_OPEN = 1;
const WS_CLOSING = 2;
const WS_CLOSED = 3;

const EMPTY_PAYLOAD = new Uint8Array(0);
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

const responseHeadSchema = z.object({ status: z.number(), headers: z.record(z.string(), z.string()) });
const abortSchema = z.object({ reason: z.string() });
const wsCloseSchema = z.object({ code: z.number(), reason: z.string() });
const wsOpenedSchema = z.object({ protocol: z.string() });

type ResponseHead = z.infer<typeof responseHeadSchema>;
type AbortPayload = z.infer<typeof abortSchema>;
type WsClosePayload = z.infer<typeof wsCloseSchema>;

const isResponseHead = (value: unknown): value is ResponseHead => responseHeadSchema.safeParse(value).success;
const isAbortPayload = (value: unknown): value is AbortPayload => abortSchema.safeParse(value).success;
const isWsClosePayload = (value: unknown): value is WsClosePayload => wsCloseSchema.safeParse(value).success;
export const isText = (value: unknown): value is string => typeof value === 'string';

export const toError = <Failure,>(value: Failure) => (value instanceof Error ? value : new Error(String(value)));
export const abortError = () => new DOMException('The operation was aborted.', 'AbortError');

export interface RelayTunnelSocket {
  readonly readyState: number;
  readonly protocol: string;
  readonly bufferedAmount: number;
  onopen: (() => void) | null;
  onmessage: ((event: { data: string | ArrayBuffer }) => void) | null;
  onerror: (() => void) | null;
  onclose: ((event: { code: number; reason: string }) => void) | null;
  send(data: string | ArrayBuffer | ArrayBufferView): void;
  close(code?: number, reason?: string): void;
  abort(reason?: string): void;
}

export type TunnelBody = string | Uint8Array | ArrayBuffer | ReadableStream<Uint8Array> | AsyncIterable<Uint8Array>;

export interface TunnelFetchInit {
  method?: string;
  headers?: HeadersInit;
  body?: TunnelBody | null;
  signal?: AbortSignal | null;
}

export type StreamHandler = {
  handleFrame(frameType: number, payload: Uint8Array<ArrayBuffer>): void;
  fail(error: Error): void;
};

export type ActiveChannel = {
  streams: Map<number, StreamHandler>;
  assembler: ReturnType<typeof createFragmentAssembler>;
  nextStreamId(): number;
  send(frame: Uint8Array<ArrayBuffer>): void;
  pendingBytes?: () => number;
  abortStream?: (streamId: number, frame: Uint8Array<ArrayBuffer>) => void;
  dead: boolean;
};

export type WaitForChannel = (signal?: AbortSignal | null) => Promise<ActiveChannel>;

interface BodySink {
  write(bytes: Uint8Array<ArrayBuffer>): void;
  end(): void;
  fail(error: Error): void;
}

export const MAX_UNREAD_BODY_BYTES = 16 * 1024 * 1024;

type Overflow = () => void;

const enqueueBounded = (controller: ReadableStreamDefaultController<Uint8Array>, bytes: Uint8Array, limit: number, overflow: Overflow) => {
  controller.enqueue(bytes);
  if ((controller.desiredSize ?? 0) < -limit) overflow();
};

const plainSink = (controller: ReadableStreamDefaultController<Uint8Array>, limit: number, overflow: Overflow): BodySink => ({
  write(bytes) {
    enqueueBounded(controller, bytes, limit, overflow);
  },
  end() {
    controller.close();
  },
  fail(error) {
    controller.error(error);
  },
});

const gunzipSink = (controller: ReadableStreamDefaultController<Uint8Array>, limit: number, overflow: Overflow): BodySink => {
  const gunzip = createGunzip();
  let failed = false;
  gunzip.on('data', (chunk: Buffer) => {
    try {
      enqueueBounded(controller, new Uint8Array(chunk), limit, overflow);
    } catch {
      gunzip.destroy();
    }
  });
  gunzip.on('end', () => {
    try {
      controller.close();
    } catch {
      return;
    }
  });
  gunzip.on('error', (error) => {
    if (failed) return;
    failed = true;
    try {
      controller.error(error);
    } catch {
      return;
    }
  });
  return {
    write(bytes) {
      gunzip.write(bytes);
    },
    end() {
      gunzip.end();
    },
    fail(error) {
      failed = true;
      gunzip.destroy();
      try {
        controller.error(error);
      } catch {
        return;
      }
    },
  };
};

const singleChunk = (bytes: Uint8Array): AsyncIterable<Uint8Array> => ({
  async *[Symbol.asyncIterator]() {
    yield bytes;
  },
});

const streamChunks = (stream: ReadableStream<Uint8Array>): AsyncIterable<Uint8Array> => ({
  async *[Symbol.asyncIterator]() {
    const reader = stream.getReader();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return;
        if (value) yield value;
      }
    } finally {
      reader.releaseLock();
    }
  },
});

const bodyChunks = (body: TunnelBody | null | undefined): AsyncIterable<Uint8Array> | null => {
  if (body === null || body === undefined) return null;
  if (isText(body)) return singleChunk(textEncoder.encode(body));
  if (body instanceof ArrayBuffer) return singleChunk(new Uint8Array(body.slice(0)));
  if (body instanceof Uint8Array) return singleChunk(body);
  if (body instanceof ReadableStream) return streamChunks(body);
  return body;
};

const splitPathQuery = (pathWithQuery: string) => {
  const index = pathWithQuery.indexOf('?');
  if (index === -1) return { path: pathWithQuery, query: '' };
  return { path: pathWithQuery.slice(0, index), query: pathWithQuery.slice(index + 1) };
};

const copyBytes = (data: ArrayBuffer | ArrayBufferView) => {
  if (data instanceof ArrayBuffer) return new Uint8Array(data.slice(0));
  const copy = new Uint8Array(data.byteLength);
  copy.set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
  return copy;
};

export const createTunnelFetch = (waitForChannel: WaitForChannel, maxUnreadBytes = MAX_UNREAD_BODY_BYTES) => async (input: string | URL, init: TunnelFetchInit = {}) => {
  const url = new URL(String(input), TUNNEL_PARSE_BASE);
  const headers: Record<string, string> = {};
  new Headers(init.headers).forEach((value, key) => {
    headers[key] = value;
  });
  const method = (init.method ?? 'GET').toUpperCase();
  const body = bodyChunks(init.body);
  const signal = init.signal ?? null;
  if (signal?.aborted) throw abortError();
  const channel = await waitForChannel(signal);
  const streamId = channel.nextStreamId();

  return await new Promise<Response>((resolve, reject) => {
    let responseDelivered = false;
    let finished = false;
    let sink: BodySink | null = null;
    let onAbort: (() => void) | null = null;

    const cleanupStream = () => {
      channel.streams.delete(streamId);
      channel.assembler.dropStream(streamId);
      if (onAbort) signal?.removeEventListener('abort', onAbort);
    };

    const finishError = (error: Error) => {
      if (finished) return;
      finished = true;
      cleanupStream();
      if (!responseDelivered) {
        reject(error);
        return;
      }
      try {
        sink?.fail(error);
      } catch {
        return;
      }
    };

    const sendAbort = (reason: string) => {
      if (!channel.dead) channel.send(encodeTunnelFrame(TunnelFrameType.StreamAbort, streamId, encodeJsonPayload({ reason })));
    };

    onAbort = () => {
      sendAbort('aborted');
      finishError(abortError());
    };

    const overflow = () => {
      sendAbort('response body overflow');
      finishError(new Error(`relay response body left more than ${maxUnreadBytes} bytes unread`));
    };

    channel.streams.set(streamId, {
      handleFrame(frameType, payload) {
        if (frameType === TunnelFrameType.HttpResponse) {
          if (responseDelivered || finished) return;
          let head: ResponseHead;
          try {
            head = decodeJsonPayload(payload, isResponseHead);
          } catch (error) {
            sendAbort('malformed response head');
            finishError(toError(error));
            return;
          }
          const nullBody = head.status === 204 || head.status === 205 || head.status === 304;
          const { [TUNNEL_CONTENT_ENCODING_HEADER]: contentEncoding, ...responseHeaders } = head.headers;
          let responseBody: ReadableStream<Uint8Array> | null = null;
          if (!nullBody) {
            responseBody = new ReadableStream<Uint8Array>({
              start(controller) {
                sink = contentEncoding === 'gzip' ? gunzipSink(controller, maxUnreadBytes, overflow) : plainSink(controller, maxUnreadBytes, overflow);
              },
              cancel() {
                if (finished) return;
                finished = true;
                cleanupStream();
                sendAbort('response body cancelled');
              },
            }, new ByteLengthQueuingStrategy({ highWaterMark: 0 }));
          }
          responseDelivered = true;
          resolve(new Response(responseBody, { status: head.status, headers: responseHeaders }));
          if (nullBody) {
            finished = true;
            cleanupStream();
          }
          return;
        }
        if (frameType === TunnelFrameType.HttpBody) {
          if (!responseDelivered || finished) return;
          try {
            sink?.write(payload);
          } catch {
            return;
          }
          return;
        }
        if (frameType === TunnelFrameType.StreamEnd) {
          if (finished) return;
          if (!responseDelivered) {
            finishError(new Error('tunnel stream ended before response head'));
            return;
          }
          finished = true;
          cleanupStream();
          try {
            sink?.end();
          } catch {
            return;
          }
          return;
        }
        if (frameType === TunnelFrameType.StreamAbort) {
          let reason = 'stream aborted by host';
          try {
            reason = decodeJsonPayload(payload, isAbortPayload).reason;
          } catch {
            reason = 'stream aborted by host';
          }
          finishError(new Error(reason));
        }
      },
      fail(error) {
        finishError(new Error(error.message));
      },
    });

    if (signal) signal.addEventListener('abort', onAbort, { once: true });

    const head = {
      method,
      path: url.pathname,
      query: url.search.startsWith('?') ? url.search.slice(1) : url.search,
      headers: { ...headers, [TUNNEL_ACCEPT_ENCODING_HEADER]: 'gzip' },
      hasBody: body !== null,
    };
    channel.send(encodeTunnelFrame(TunnelFrameType.HttpRequest, streamId, encodeJsonPayload(head)));
    void (async () => {
      try {
        let sentBodyFrame = false;
        if (body) {
          for await (const chunk of body) {
            if (finished || channel.dead) return;
            for (const piece of chunkPayload(chunk)) {
              channel.send(encodeTunnelFrame(TunnelFrameType.HttpBody, streamId, piece));
              sentBodyFrame = true;
            }
          }
        }
        if (finished || channel.dead) return;
        if (body && !sentBodyFrame) channel.send(encodeTunnelFrame(TunnelFrameType.HttpBody, streamId, EMPTY_PAYLOAD));
        channel.send(encodeTunnelFrame(TunnelFrameType.StreamEnd, streamId, EMPTY_PAYLOAD));
      } catch (error) {
        sendAbort('request body failed');
        finishError(toError(error));
      }
    })();
  });
};

export const createTunnelSocketOpener = (waitForChannel: WaitForChannel) => (pathWithQuery: string, protocols?: string[]) => {
  let readyState = WS_CONNECTING;
  let protocol = '';
  let channelRef: ActiveChannel | null = null;
  let streamId = 0;
  let finished = false;

  const settleClose = (code: number, reason: string, errored = false) => {
    if (finished) return;
    finished = true;
    if (channelRef) {
      channelRef.streams.delete(streamId);
      channelRef.assembler.dropStream(streamId);
    }
    readyState = WS_CLOSED;
    if (errored) {
      try {
        socket.onerror?.();
      } catch {
        readyState = WS_CLOSED;
      }
    }
    try {
      socket.onclose?.({ code, reason });
    } catch {
      readyState = WS_CLOSED;
    }
  };

  const socket: RelayTunnelSocket = {
    get readyState() {
      return readyState;
    },
    get protocol() {
      return protocol;
    },
    get bufferedAmount() {
      return channelRef?.pendingBytes?.() ?? 0;
    },
    onopen: null,
    onmessage: null,
    onerror: null,
    onclose: null,
    send(data) {
      if (readyState !== WS_OPEN || !channelRef || channelRef.dead) throw new Error('relay tunnel socket is not open');
      const frameType = isText(data) ? TunnelFrameType.WsText : TunnelFrameType.WsBinary;
      const bytes = isText(data) ? textEncoder.encode(data) : copyBytes(data);
      for (const frame of encodeFragmentedMessage(frameType, streamId, bytes)) {
        channelRef.send(frame);
      }
    },
    close(code = 1000, reason = '') {
      if (readyState === WS_CLOSED || readyState === WS_CLOSING) return;
      if (readyState === WS_OPEN && channelRef && !channelRef.dead) {
        readyState = WS_CLOSING;
        channelRef.send(encodeTunnelFrame(TunnelFrameType.WsClose, streamId, encodeJsonPayload({ code, reason })));
      }
      settleClose(code, reason);
    },
    abort(reason = 'aborted') {
      if (readyState === WS_CLOSED) return;
      if (channelRef && !channelRef.dead && streamId !== 0) {
        const frame = encodeTunnelFrame(TunnelFrameType.StreamAbort, streamId, encodeJsonPayload({ reason }));
        if (channelRef.abortStream) channelRef.abortStream(streamId, frame);
        else channelRef.send(frame);
      }
      settleClose(1006, reason);
    },
  };

  void (async () => {
    let channel: ActiveChannel;
    try {
      channel = await waitForChannel();
    } catch (error) {
      settleClose(1006, toError(error).message, true);
      return;
    }
    if (finished) return;
    channelRef = channel;
    streamId = channel.nextStreamId();
    channel.streams.set(streamId, {
      handleFrame(frameType, payload) {
        if (frameType === TunnelFrameType.WsOpened) {
          if (readyState !== WS_CONNECTING) return;
          readyState = WS_OPEN;
          try {
            const opened = wsOpenedSchema.safeParse(JSON.parse(textDecoder.decode(payload)));
            if (opened.success) protocol = opened.data.protocol;
          } catch {
            protocol = '';
          }
          try {
            socket.onopen?.();
          } catch {
            return;
          }
          return;
        }
        if (frameType === TunnelFrameType.WsText || frameType === TunnelFrameType.WsBinary) {
          const data = frameType === TunnelFrameType.WsText ? textDecoder.decode(payload) : payload.slice().buffer;
          try {
            socket.onmessage?.({ data });
          } catch {
            return;
          }
          return;
        }
        if (frameType === TunnelFrameType.WsClose) {
          let close: WsClosePayload = { code: 1000, reason: '' };
          try {
            close = decodeJsonPayload(payload, isWsClosePayload);
          } catch {
            close = { code: 1000, reason: '' };
          }
          settleClose(close.code, close.reason);
          return;
        }
        if (frameType === TunnelFrameType.StreamAbort) {
          let reason = 'stream aborted';
          try {
            reason = decodeJsonPayload(payload, isAbortPayload).reason;
          } catch {
            reason = 'stream aborted';
          }
          settleClose(1006, reason, true);
        }
      },
      fail(error) {
        settleClose(1012, error.message, true);
      },
    });
    const { path, query } = splitPathQuery(pathWithQuery);
    const open = protocols && protocols.length > 0 ? { path, query, protocols } : { path, query };
    channel.send(encodeTunnelFrame(TunnelFrameType.WsOpen, streamId, encodeJsonPayload(open)));
  })();

  return socket;
};
