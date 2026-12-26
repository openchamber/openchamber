
import { Readable, pipeline } from 'node:stream';
import { createGzip } from 'node:zlib';
import { WebSocket } from 'ws';
import type { WebSocket as RelayWebSocket } from '../shared/websocket-contracts.js';

import {
  MAX_TUNNEL_PAYLOAD_BYTES,
  TunnelFrameType,
  chunkPayload,
  createFragmentAssembler,
  decodeJsonPayload,
  decodeTunnelFrame,
  encodeJsonPayload,
  encodeTunnelFrame,
  frameStreamId,
  frameTypeOf,
} from './tunnel-codec.js';
import { createKnownChunks } from './body-chunks.js';
import {
  BROWSER_ONLY_RESPONSE_HEADERS,
  EVENT_STREAM_CONTENT_TYPE,
  EVENT_WS_PATH,
  JSON_CONTENT_TYPE,
  TUNNEL_REUSE_HEADER,
  createRequestHeadReader,
  deflateStream,
  deflatedWaitMs,
  readReusableBody,
  wholeBody,
} from './compact-channel.js';
import { createStreamDeflater, DEFLATED_STREAM_ENCODING } from './stream-deflate.js';
import { HEARTBEAT_WAIT_MS, NEXT_FRAME_WAIT_MS } from './downstream-scheduler.js';
import { relayProofHeaders } from './provenance.js';

interface HttpRequestPayload {
  method: string;
  path: string;
  query: string;
  headers: object;
  hasBody?: unknown;
}

interface WsOpenPayload {
  path: string;
  query: string;
  protocols?: unknown[];
}

interface WsOpenedPayload { protocol?: string; deflate?: boolean }
interface WsClosePayload { code?: unknown; reason?: unknown }

interface HttpStream {
  kind: 'http';
  abort: AbortController;
  body: { enqueue(payload: Uint8Array<ArrayBuffer>): void; close(): void; error(error: Error): void } | null;
  noBody: boolean;
}

interface WsStream { kind: 'ws'; socket: RelayWebSocket<Buffer>; opened: boolean; deflater: ReturnType<typeof createStreamDeflater> | null }

export interface TunnelHostDependencies {
  connectionId: string;
  getLocalPort: () => number | undefined;
  sendFrame: (plaintextFrame: Uint8Array<ArrayBuffer>, waitMs: number) => void | Promise<void>;
  getBufferedAmount: () => number;
  bodyDeliveryTimeoutMs?: number;
  responseChunkBytes?: number | undefined;
  cancelPendingFrames?: (streamId: number) => void;
  compact?: boolean;
}

const hasPayloadFields = (parsed: unknown): parsed is {
  method?: unknown; path?: unknown; query?: unknown; headers?: unknown; protocols?: unknown;
} => Boolean(parsed && typeof parsed === 'object');
const isString = (value: unknown): value is string => typeof value === 'string';
const isInteger = (value: unknown): value is number => Number.isInteger(value);
const hasErrorMessage = (value: unknown): value is { message?: unknown } => value !== null && value !== undefined;

const isAllowedHttpPath = (pathname: string) =>
  pathname === '/health'
  || pathname === '/api'
  || pathname.startsWith('/api/')
  || pathname === '/auth'
  || pathname.startsWith('/auth/');

const allowedLoopbackHttpPath = (path: string): string | null => {
  if (!path.startsWith('/')) return null;
  const { pathname } = new URL(`http://127.0.0.1${path}`);
  return isAllowedHttpPath(pathname) ? pathname : null;
};

const ALLOWED_WS_PATHS = new Set([
  '/api/global/event/ws',
  '/api/event/ws',
  '/api/terminal/ws',
  '/api/dictation/ws',
  '/api/dev-tunnel',
]);
const GUEST_SURFACE_WS_PATH = /^\/api\/guests\/[a-z][a-z0-9-]*\/surface\/ws$/;
const SPACE_WS_PATH = /^\/api\/spaces\/[0-9a-f]{12}\/(?:terminal\/ws|dev-tunnel|event\/ws|global\/event\/ws)$/;
export const isAllowedRelayWebSocketPath = (pathname: string) => ALLOWED_WS_PATHS.has(pathname) || GUEST_SURFACE_WS_PATH.test(pathname) || SPACE_WS_PATH.test(pathname);

const STRIPPED_REQUEST_HEADERS = new Set([
  'connection',
  'keep-alive',
  'transfer-encoding',
  'upgrade',
  'host',
  'content-length',
  'accept-encoding',
]);

const TUNNEL_ACCEPT_ENCODING_HEADER = 'x-openchamber-tunnel-accept-encoding';
const TUNNEL_NO_ANSWER_HEADER = 'x-openchamber-tunnel-no-answer';
const TUNNEL_CONTENT_ENCODING_HEADER = 'x-openchamber-tunnel-content-encoding';
const COMPRESSION_MIN_BYTES = 1024;
const COMPRESSIBLE_CONTENT_TYPE = /^(?:application\/(?:json|[\w.+-]+\+json|javascript|xml|[\w.+-]+\+xml)|text\/(?!event-stream)[\w.+-]+|image\/svg\+xml)\s*(?:;|$)/i;

const shouldCompressResponse = (request: HttpRequestPayload, method: string, response: Response): response is Response & { body: ReadableStream<Uint8Array<ArrayBuffer>> } => {
  if (method === 'HEAD' || !response.body) return false;
  const entries: [string, unknown][] = Object.entries(request.headers ?? {});
  const accepted = entries
    .find(([name]) => name.toLowerCase() === TUNNEL_ACCEPT_ENCODING_HEADER)?.[1];
  if (accepted !== 'gzip') return false;
  if (!COMPRESSIBLE_CONTENT_TYPE.test(response.headers.get('content-type') ?? '')) return false;
  const length = Number(response.headers.get('content-length'));
  return !(Number.isFinite(length) && length > 0 && length < COMPRESSION_MIN_BYTES);
};

const STRIPPED_RESPONSE_HEADERS = new Set([
  'connection',
  'keep-alive',
  'transfer-encoding',
  'content-length',
  'content-encoding',
]);

const BACKPRESSURE_LIMIT_BYTES = 4 * 1024 * 1024;
const BACKPRESSURE_POLL_MS = 20;

const BODY_BUFFER_MAX_BYTES = 512 * 1024;
const BODY_DELIVERY_TIMEOUT_MS = 15_000;
const MAX_PENDING_WS_BYTES = 16 * 1024 * 1024;
const MAX_PENDING_WS_MESSAGES = 1024;
const CAN_PAUSE_WS_READS = !process.versions.bun;

const HEARTBEAT_FRAME_MAX_BYTES = 256;
const contains = (frame: Uint8Array<ArrayBuffer>, text: string) => Buffer.from(frame.buffer, frame.byteOffset, frame.byteLength).includes(text);
const isHeartbeatFrame = (frameType: number, frame: Uint8Array<ArrayBuffer>) =>
  (frameType === TunnelFrameType.WsText || frameType === TunnelFrameType.HttpBody)
  && frame.length <= HEARTBEAT_FRAME_MAX_BYTES
  && contains(frame, ':heartbeat');

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const isHttpRequestPayload = (parsed: unknown): parsed is HttpRequestPayload =>
  Boolean(hasPayloadFields(parsed)
    && typeof parsed.method === 'string'
    && typeof parsed.path === 'string'
    && typeof parsed.query === 'string'
    && parsed.headers && typeof parsed.headers === 'object');

const isWsOpenPayload = (parsed: unknown): parsed is WsOpenPayload =>
  Boolean(hasPayloadFields(parsed)
    && typeof parsed.path === 'string'
    && typeof parsed.query === 'string'
    && (parsed.protocols === undefined || Array.isArray(parsed.protocols)));

const isWsClosePayload = (parsed: unknown): parsed is WsClosePayload => Boolean(parsed && typeof parsed === 'object');

export const createTunnelHost = ({ connectionId, getLocalPort, sendFrame, getBufferedAmount, bodyDeliveryTimeoutMs = BODY_DELIVERY_TIMEOUT_MS, responseChunkBytes = MAX_TUNNEL_PAYLOAD_BYTES, cancelPendingFrames = () => {}, compact = false }: TunnelHostDependencies) => {
  const streams = new Map<number, HttpStream | WsStream>();
  const assembler = createFragmentAssembler();
  const knownChunks = createKnownChunks();
  const requestHeads = createRequestHeadReader();
  let closed = false;
  let pendingWsBytes = 0;
  let pendingWsMessages = 0;

  const finiteResponses = new Set<number>();
  const unansweredStreams = new Set<number>();

  const isUnanswered = (frame: Uint8Array<ArrayBuffer>) => {
    const streamId = frameStreamId(frame);
    if (!unansweredStreams.has(streamId)) return false;
    const frameType = frameTypeOf(frame);
    if (frameType === TunnelFrameType.StreamEnd || frameType === TunnelFrameType.StreamAbort) unansweredStreams.delete(streamId);
    return true;
  };

  const frameWaitMs = (frame: Uint8Array<ArrayBuffer>) => {
    const frameType = frameTypeOf(frame);
    const streamId = frameStreamId(frame);
    if (frameType === TunnelFrameType.StreamEnd || frameType === TunnelFrameType.StreamAbort) {
      finiteResponses.delete(streamId);
      return 0;
    }
    if (isHeartbeatFrame(frameType, frame)) return HEARTBEAT_WAIT_MS;
    if (frameType === TunnelFrameType.HttpResponse && !contains(frame, 'text/event-stream')) finiteResponses.add(streamId);
    if (!finiteResponses.has(streamId)) return 0;
    return frameType === TunnelFrameType.HttpResponse || frame.length < responseChunkBytes ? NEXT_FRAME_WAIT_MS : 0;
  };

  const send = async (frame: Uint8Array<ArrayBuffer>, waitMs = frameWaitMs(frame)) => {
    if (closed || isUnanswered(frame)) return;
    await sendFrame(frame, waitMs);
  };

  const sendJson = <Payload>(frameType: number, streamId: number, payload: Payload) =>
    send(encodeTunnelFrame(frameType, streamId, encodeJsonPayload(payload)));

  const sendAbort = async (streamId: number, cause: unknown) => {
    await sendJson(TunnelFrameType.StreamAbort, streamId, { reason: String(cause ?? 'stream error') });
  };

  const dropStream = (streamId: number) => {
    const stream = streams.get(streamId);
    if (stream?.kind === 'ws') stream.deflater?.close();
    streams.delete(streamId);
    finiteResponses.delete(streamId);
    assembler.dropStream(streamId);
  };

  const abortLocalStream = (streamId: number, reason: string) => {
    const stream = streams.get(streamId);
    if (!stream) return;
    dropStream(streamId);
    cancelPendingFrames(streamId);
    if (stream.kind === 'http') {
      try {
        stream.body?.error(new Error(String(reason ?? 'aborted')));
      } catch (error) {
        void error;
      }
      stream.abort.abort();
    } else {
      try {
        stream.socket.terminate();
      } catch (error) {
        void error;
      }
    }
  };

  const waitForBackpressure = async (signal: AbortSignal | null) => {
    while (!closed && getBufferedAmount() > BACKPRESSURE_LIMIT_BYTES) {
      if (signal?.aborted) return;
      await sleep(BACKPRESSURE_POLL_MS);
    }
  };


  const buildRequestHeaders = (request: HttpRequestPayload, loopbackOrigin: string) => {
    const headers: Record<string, string> = {};
    const entries: [string, unknown][] = Object.entries(request.headers);
    for (const [name, value] of entries) {
      if (!isString(value)) continue;
      const lower = name.toLowerCase();
      if (STRIPPED_REQUEST_HEADERS.has(lower) || lower === TUNNEL_ACCEPT_ENCODING_HEADER || lower === TUNNEL_NO_ANSWER_HEADER) continue;
      if (compact && lower === TUNNEL_REUSE_HEADER) continue;
      if (/[\r\n]/.test(name) || /[\r\n]/.test(value)) continue;
      headers[lower] = value;
    }
    headers['x-openchamber-relay-connection'] = connectionId;
    Object.assign(headers, relayProofHeaders());
    headers['accept-encoding'] = 'identity';
    headers.origin = loopbackOrigin;
    return headers;
  };

  const syntheticResponse = async (streamId: number, status: number, message: string) => {
    await sendJson(TunnelFrameType.HttpResponse, streamId, {
      status,
      headers: { 'content-type': 'application/json' },
    });
    await send(encodeTunnelFrame(TunnelFrameType.HttpBody, streamId, encodeJsonPayload({ error: message, reason: message, source: 'relay-tunnel-host' })));
    await send(encodeTunnelFrame(TunnelFrameType.StreamEnd, streamId, new Uint8Array(0)));
  };

  const forwardRequest = async (streamId: number, stream: HttpStream, url: string, method: string, request: HttpRequestPayload, body: Buffer<ArrayBuffer> | ReadableStream<Uint8Array<ArrayBuffer>> | null, loopbackOrigin: string) => {
    let response;
    try {
      const options: RequestInit & { duplex: 'half' | undefined } = {
        method,
        headers: buildRequestHeaders(request, loopbackOrigin),
        body,
        duplex: body ? 'half' : undefined,
        signal: stream.abort.signal,
        redirect: 'manual',
      };
      response = await fetch(url, options);
    } catch (error) {
      if (streams.get(streamId) === stream) {
        dropStream(streamId);
        await sendAbort(streamId, (hasErrorMessage(error) ? error.message : undefined) ?? 'loopback request failed');
      }
      return;
    }

    const responseHeaders: Record<string, string> = {};
    for (const [name, value] of response.headers.entries()) {
      if (STRIPPED_RESPONSE_HEADERS.has(name) || (compact && BROWSER_ONLY_RESPONSE_HEADERS.has(name))) continue;
      responseHeaders[name] = value;
    }
    if (closed || stream.abort.signal.aborted) {
      await response.body?.cancel();
      return;
    }
    let responseBody: AsyncIterable<Uint8Array> | null;
    let bodyWaitMs: number | undefined;
    const contentType = response.headers.get('content-type') ?? '';
    const reusable = compact && response.status === 200 && Object.hasOwn(request.headers, TUNNEL_REUSE_HEADER) && JSON_CONTENT_TYPE.test(contentType);
    let read: Awaited<ReturnType<typeof readReusableBody>> = null;
    try {
      if (reusable) read = await readReusableBody(response);
    } catch (error) {
      if (streams.get(streamId) === stream) {
        dropStream(streamId);
        await sendAbort(streamId, (hasErrorMessage(error) ? error.message : undefined) ?? 'loopback response failed');
      }
      return;
    }
    if (read) {
      const reused = read.rest ? null : knownChunks.encode(read.body);
      if (reused) responseHeaders[TUNNEL_REUSE_HEADER] = 'chunks';
      const plain = reused ? Readable.from([reused]) : Readable.from(wholeBody(read));
      const compress = (reused ?? read.body).length >= COMPRESSION_MIN_BYTES;
      if (compress) responseHeaders[TUNNEL_CONTENT_ENCODING_HEADER] = 'gzip';
      responseBody = compress ? pipeline(plain, createGzip(), () => {}) : plain;
    } else if (compact && response.body && EVENT_STREAM_CONTENT_TYPE.test(contentType)) {
      responseHeaders[TUNNEL_CONTENT_ENCODING_HEADER] = DEFLATED_STREAM_ENCODING;
      responseBody = deflateStream(response.body, stream.abort.signal, (waitMs) => { bodyWaitMs = waitMs; });
    } else if (shouldCompressResponse(request, method, response)) {
      responseHeaders[TUNNEL_CONTENT_ENCODING_HEADER] = 'gzip';
      responseBody = pipeline(Readable.fromWeb(response.body), createGzip(), () => {});
    } else {
      responseBody = response.body;
    }

    try {
      await sendJson(TunnelFrameType.HttpResponse, streamId, { status: response.status, headers: responseHeaders });
      if (responseBody) {
        for await (const chunk of responseBody) {
          if (closed || stream.abort.signal.aborted) return;
          const bytes = chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk);
          const pieces = chunkPayload(bytes, responseChunkBytes);
          const groupSize = Math.max(1, Math.floor(MAX_TUNNEL_PAYLOAD_BYTES / responseChunkBytes));
          for (let offset = 0; offset < pieces.length; offset += groupSize) {
            await waitForBackpressure(stream.abort.signal);
            if (closed || stream.abort.signal.aborted) return;
            await Promise.all(pieces.slice(offset, offset + groupSize).map(piece =>
              send(encodeTunnelFrame(TunnelFrameType.HttpBody, streamId, piece), bodyWaitMs)));
          }
        }
      }
      if (streams.get(streamId) === stream) {
        dropStream(streamId);
        await send(encodeTunnelFrame(TunnelFrameType.StreamEnd, streamId, new Uint8Array(0)));
      }
    } catch (error) {
      if (streams.get(streamId) === stream) {
        dropStream(streamId);
        await sendAbort(streamId, (hasErrorMessage(error) ? error.message : undefined) ?? 'loopback response failed');
      }
    }
  };

  const runHttpStream = async (streamId: number, request: HttpRequestPayload) => {
    const method = request.method.toUpperCase();
    const allowedPath = allowedLoopbackHttpPath(request.path);
    if (!allowedPath) {
      dropStream(streamId);
      await syntheticResponse(streamId, 403, 'Path is not allowed through the relay');
      return;
    }

    const stream = streams.get(streamId);
    if (!stream || stream.kind !== 'http') return;

    const hasBody = method !== 'GET' && method !== 'HEAD';
    const loopbackOrigin = `http://127.0.0.1:${getLocalPort()}`;
    const url = `${loopbackOrigin}${allowedPath}${request.query ? `?${request.query}` : ''}`;

    if (!hasBody) {
      stream.noBody = true;
      await forwardRequest(streamId, stream, url, method, request, null, loopbackOrigin);
      return;
    }

    const buffered: Uint8Array<ArrayBuffer>[] = [];
    let bufferedBytes = 0;
    let bodyFrameCount = 0;
    let liveStream: ReadableStream<Uint8Array<ArrayBuffer>> | null = null;
    let liveController: ReadableStreamDefaultController<Uint8Array<ArrayBuffer>> | null = null;
    let completed = false;
    let bodyFailure: Error | null = null;
    let resolveBodyEnd: () => void;
    const bodyEnded = new Promise<void>((resolve) => { resolveBodyEnd = resolve; });
    const getBodyFailure = (): Error | null => bodyFailure;
    const getLiveController = () => {
      if (!liveController) throw new Error('relay request body controller is missing');
      return liveController;
    };

    const finishBody = (error: Error | null) => {
      if (completed) return;
      completed = true;
      bodyFailure = error ?? null;
      if (liveController) {
        try {
          if (error) liveController.error(error);
          else liveController.close();
        } catch (error) {
          void error;
        }
      }
      resolveBodyEnd();
    };

    let deliveryDeadline: NodeJS.Timeout | null = null;
    const switchToLive = () => {
      liveStream = new ReadableStream<Uint8Array<ArrayBuffer>>({
        start(controller) {
          liveController = controller;
          stream.body = controller;
        },
      });
      for (const chunk of buffered) {
        try { getLiveController().enqueue(chunk); } catch { break; }
      }
      buffered.length = 0;
      if (deliveryDeadline) clearTimeout(deliveryDeadline);
      resolveBodyEnd();
      void forwardRequest(streamId, stream, url, method, request, liveStream, loopbackOrigin);
    };

    stream.body = {
      enqueue(payload) {
        if (completed) return;
        bodyFrameCount += 1;
        if (liveController) {
          try { liveController.enqueue(payload); } catch (error) {
            void error;
          }
          return;
        }
        buffered.push(payload);
        bufferedBytes += payload.length;
        if (bufferedBytes > BODY_BUFFER_MAX_BYTES) {
          switchToLive();
        }
      },
      close() {
        finishBody(null);
      },
      error(error) {
        finishBody(error);
      },
    };

    deliveryDeadline = setTimeout(() => {
      if (streams.get(streamId) === stream && !completed && !liveStream) {
        dropStream(streamId);
        void sendAbort(streamId, 'tunnel request body was not delivered in time');
        finishBody(new Error('tunnel request body was not delivered in time'));
      }
    }, bodyDeliveryTimeoutMs);
    deliveryDeadline.unref?.();

    await bodyEnded;
    if (deliveryDeadline) clearTimeout(deliveryDeadline);
    if (streams.get(streamId) !== stream) return;
    const failure = getBodyFailure();
    if (failure) {
      dropStream(streamId);
      await sendAbort(streamId, failure.message ?? 'tunnel request body failed');
      return;
    }
    if (liveStream) return;

    if (request.hasBody === true && bodyFrameCount === 0) {
      dropStream(streamId);
      await sendAbort(streamId, 'tunnel request body frames were lost');
      return;
    }

    stream.body = null;
    await forwardRequest(streamId, stream, url, method, request, Buffer.concat(buffered), loopbackOrigin);
  };

  const handleHttpRequest = (streamId: number, payload: Uint8Array) => {
    if (streams.has(streamId)) {
      abortLocalStream(streamId, 'duplicate stream id');
      void sendAbort(streamId, 'duplicate stream id');
      return;
    }
    let request;
    try {
      request = compact ? requestHeads.read(payload) : decodeJsonPayload(payload, isHttpRequestPayload);
    } catch (error) {
      void sendAbort(streamId, (hasErrorMessage(error) ? error.message : undefined) ?? 'malformed request');
      return;
    }
    const stream: HttpStream = { kind: 'http', abort: new AbortController(), body: null, noBody: false };
    streams.set(streamId, stream);
    if (TUNNEL_NO_ANSWER_HEADER in request.headers) unansweredStreams.add(streamId);
    void runHttpStream(streamId, request);
  };

  const handleHttpBody = (streamId: number, payload: Uint8Array<ArrayBuffer>) => {
    const stream = streams.get(streamId);
    if (!stream || stream.kind !== 'http' || stream.noBody) return;
    try {
      stream.body?.enqueue(payload);
    } catch (error) {
      void error;
    }
  };

  const handleStreamEnd = (streamId: number) => {
    const stream = streams.get(streamId);
    if (!stream || stream.kind !== 'http') return;
    try {
      stream.body?.close();
    } catch (error) {
      void error;
    }
  };


  const handleWsOpen = (streamId: number, payload: Uint8Array) => {
    if (streams.has(streamId)) {
      abortLocalStream(streamId, 'duplicate stream id');
      void sendAbort(streamId, 'duplicate stream id');
      return;
    }
    let open;
    try {
      open = decodeJsonPayload(payload, isWsOpenPayload);
    } catch (error) {
      void sendAbort(streamId, (hasErrorMessage(error) ? error.message : undefined) ?? 'malformed ws open');
      return;
    }
    if (!isAllowedRelayWebSocketPath(open.path)) {
      void sendAbort(streamId, 'Path is not allowed through the relay');
      return;
    }

    const url = `ws://127.0.0.1:${getLocalPort()}${open.path}${open.query ? `?${open.query}` : ''}`;
    const dialHeaders = {
      'x-openchamber-relay-connection': connectionId,
      ...relayProofHeaders(),
      origin: `http://127.0.0.1:${getLocalPort()}`,
    };
    let socket;
    try {
      socket = new WebSocket(url, open.protocols, {
        headers: dialHeaders,
        maxPayload: MAX_PENDING_WS_BYTES,
      });
    } catch (error) {
      void sendAbort(streamId, (hasErrorMessage(error) ? error.message : undefined) ?? 'ws dial failed');
      return;
    }
    const deflater = compact && EVENT_WS_PATH.test(open.path) ? createStreamDeflater() : null;
    const stream: WsStream = { kind: 'ws', socket, opened: false, deflater };
    streams.set(streamId, stream);
    let outputChain = Promise.resolve();
    let socketPendingMessages = 0;

    socket.on('open', () => {
      if (streams.get(streamId) !== stream) return;
      stream.opened = true;
      const opened: WsOpenedPayload = {};
      if (socket.protocol) opened.protocol = socket.protocol;
      if (deflater) opened.deflate = true;
      void sendJson(TunnelFrameType.WsOpened, streamId, opened);
    });
    socket.on('message', (data, isBinary) => {
      if (streams.get(streamId) !== stream || closed) return;
      const bytes = Buffer.isBuffer(data) ? new Uint8Array(data) : new Uint8Array(Buffer.concat(data));
      const frameType = isBinary ? TunnelFrameType.WsBinary : TunnelFrameType.WsText;
      if (pendingWsBytes + bytes.length > MAX_PENDING_WS_BYTES || pendingWsMessages >= MAX_PENDING_WS_MESSAGES) {
        abortLocalStream(streamId, 'upstream WebSocket exceeded downstream queue limit');
        void sendAbort(streamId, 'upstream WebSocket exceeded downstream queue limit');
        return;
      }
      pendingWsBytes += bytes.length;
      pendingWsMessages += 1;
      socketPendingMessages += 1;
      if (CAN_PAUSE_WS_READS) socket.pause();
      outputChain = outputChain.then(async () => {
        const deflates = deflater !== null && !isBinary;
        const waitMs = deflates ? deflatedWaitMs(bytes) : undefined;
        const chunks = chunkPayload(deflates ? await deflater.flush(bytes) : bytes, responseChunkBytes);
        const groupSize = Math.max(1, Math.floor(MAX_TUNNEL_PAYLOAD_BYTES / responseChunkBytes));
        for (let offset = 0; offset < chunks.length; offset += groupSize) {
          await waitForBackpressure(null);
          if (streams.get(streamId) !== stream || closed) return;
          await Promise.all(chunks.slice(offset, offset + groupSize).map((chunk, index) =>
            send(encodeTunnelFrame(frameType, streamId, chunk, offset + index < chunks.length - 1), waitMs)));
        }
      }).catch(() => {
        abortLocalStream(streamId, 'upstream WebSocket forwarding failed');
        void sendAbort(streamId, 'upstream WebSocket forwarding failed');
      }).finally(() => {
        pendingWsBytes -= bytes.length;
        pendingWsMessages -= 1;
        socketPendingMessages -= 1;
        if (CAN_PAUSE_WS_READS && socketPendingMessages === 0 && streams.get(streamId) === stream && socket.readyState === WebSocket.OPEN) socket.resume();
      });
    });
    socket.on('close', (code, reasonBuffer) => {
      void outputChain.then(async () => {
        if (streams.get(streamId) !== stream) return;
        dropStream(streamId);
        const reason = reasonBuffer ? reasonBuffer.toString('utf8') : '';
        if (stream.opened) {
          await sendJson(TunnelFrameType.WsClose, streamId, { code: code || 1000, reason });
        } else {
          await sendAbort(streamId, reason || `upstream ws closed (${code || 'no code'})`);
        }
      });
    });
    socket.on('error', (error) => {
      if (streams.get(streamId) !== stream) return;
      if (!stream.opened) {
        dropStream(streamId);
        try {
          socket.terminate();
        } catch (error) {
          void error;
        }
        void sendAbort(streamId, error?.message ?? 'upstream ws error');
      }
    });
  };

  const handleWsMessage = (streamId: number, frameType: number, message: Uint8Array) => {
    const stream = streams.get(streamId);
    if (!stream || stream.kind !== 'ws' || stream.socket.readyState !== WebSocket.OPEN) return;
    if (frameType === TunnelFrameType.WsText) {
      stream.socket.send(Buffer.from(message).toString('utf8'));
    } else {
      stream.socket.send(message, { binary: true });
    }
  };

  const handleWsClose = (streamId: number, payload: Uint8Array) => {
    const stream = streams.get(streamId);
    if (!stream || stream.kind !== 'ws') return;
    dropStream(streamId);
    cancelPendingFrames(streamId);
    let close: WsClosePayload = { code: 1000, reason: '' };
    try {
      close = decodeJsonPayload(payload, isWsClosePayload);
    } catch (error) {
      void error;
    }
    const code = isInteger(close.code) && close.code >= 1000 && close.code <= 4999 ? close.code : 1000;
    try {
      if (CAN_PAUSE_WS_READS) stream.socket.resume();
      stream.socket.close(code, isString(close.reason) ? close.reason : '');
    } catch {
      stream.socket.terminate();
    }
  };


  const handleFrame = async (plaintextFrame: Uint8Array) => {
    if (closed) return;
    const frame = decodeTunnelFrame(plaintextFrame);

    if (frame.frameType === TunnelFrameType.WsText || frame.frameType === TunnelFrameType.WsBinary) {
      const message = assembler.push(frame);
      if (message === null) return;
      handleWsMessage(frame.streamId, frame.frameType, message);
      return;
    }

    switch (frame.frameType) {
      case TunnelFrameType.HttpRequest:
        handleHttpRequest(frame.streamId, frame.payload);
        return;
      case TunnelFrameType.HttpBody:
        handleHttpBody(frame.streamId, frame.payload);
        return;
      case TunnelFrameType.StreamEnd:
        handleStreamEnd(frame.streamId);
        return;
      case TunnelFrameType.StreamAbort:
        abortLocalStream(frame.streamId, 'aborted by client');
        return;
      case TunnelFrameType.WsOpen:
        handleWsOpen(frame.streamId, frame.payload);
        return;
      case TunnelFrameType.WsClose:
        handleWsClose(frame.streamId, frame.payload);
        return;
      case TunnelFrameType.KnownChunks:
        if (compact) knownChunks.add(frame.payload);
        return;
      case TunnelFrameType.Ping:
        await send(encodeTunnelFrame(TunnelFrameType.Pong, frame.streamId, new Uint8Array(0)));
        return;
      case TunnelFrameType.Pong:
        return;
      default:
        return;
    }
  };

  const close = () => {
    if (closed) return;
    closed = true;
    for (const streamId of [...streams.keys()]) {
      abortLocalStream(streamId, 'connection closed');
    }
    streams.clear();
  };

  return {
    handleFrame,
    close,
    get streamCount() {
      return streams.size;
    },
  };
};
