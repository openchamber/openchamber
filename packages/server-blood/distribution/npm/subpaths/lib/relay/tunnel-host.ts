import { setTimeout as sleep } from 'node:timers/promises';
import { WebSocket } from 'ws';
import { z } from 'zod';
import type { TunnelFrameTypeValue } from '@openchamber/ui/src/lib/relay/protocol.ts';
import { ingress, relayRequest, relayResponse, relayUpload } from '../../relay-http.js';
import { binding } from '../../native.js';
import { createKnownChunks } from './body-chunks.js';
import { createRequestHeadReader, deflatedWaitMs, EVENT_WS_PATH } from './compact-channel.js';
import { NEXT_FRAME_WAIT_MS, HEARTBEAT_WAIT_MS } from './downstream-scheduler.js';
import { createStreamDeflater } from './stream-deflate.js';
import { TunnelFrameType as types, MAX_TUNNEL_PAYLOAD_BYTES, chunkPayload, createFragmentAssembler,
  decodeJsonPayload, decodeTunnelFrame, encodeJsonPayload, encodeTunnelFrame } from './tunnel-codec.js';
import type { createTunnelHost as Create } from '../../../contracts/lib/relay/tunnel-host.js';
export type * from '../../../contracts/lib/relay/tunnel-host.js';

const endpoint = z.object({ path: z.string(), query: z.string() });
const http = endpoint.extend({ method: z.string(), headers: z.union([z.record(z.string(), z.unknown()), z.array(z.unknown())]), hasBody: z.unknown().optional() });
const open = endpoint.extend({ protocols: z.array(z.string()).optional() });
const closing = z.object({ code: z.number().int().min(1000).max(4999).catch(1000), reason: z.string().catch('') });
function accepts<T>(schema: z.ZodType<T>): Parameters<typeof decodeJsonPayload<T>>[1] {
  return (value): value is T => schema.safeParse(value).success;
}
const allowed = binding<(path: string, extra: RegExp | null) => boolean>('account.loopbackPath');
const extra = /^\/api\/(?:guests\/[a-z][a-z0-9-]*\/surface\/ws|spaces\/[0-9a-f]{12}\/(?:terminal\/ws|dev-tunnel|event\/ws|global\/event\/ws))$/;
export const isAllowedRelayWebSocketPath = (path: string) => allowed(path, extra);
const denied = 'Path is not allowed through the relay';
type Http = { kind: 'http'; abort: AbortController; upload?: ReturnType<typeof relayUpload> };
type Ws = { kind: 'ws'; socket: WebSocket; deflater: ReturnType<typeof createStreamDeflater> | null };
type Stream = Http | Ws;
type Limits = { pending: number; bytes: number };
type Delay = { finite: Set<number>; silent: Set<number>; next: number; heartbeat: number; chunk: number };
const quota = binding<(state: Limits, length: number, reserve: boolean) => boolean>('account.loopbackQuota');
const delay = binding<(state: Delay, id: number, kind: number, constants: typeof types, buffer: Buffer, hint?: number) =>
  number | null>('account.loopbackWait');
const empty = new Uint8Array();
type Opened = { protocol?: string; deflate?: boolean };
const message = <Failure>(error: Failure, fallback: string) => error instanceof Error ? error.message : fallback;
function safely(run: () => void) {
  try { run(); } catch { return; }
}
export const createTunnelHost: typeof Create = ({
  connectionId, getLocalPort, sendFrame, getBufferedAmount, bodyDeliveryTimeoutMs = 15000,
  responseChunkBytes: chunk = MAX_TUNNEL_PAYLOAD_BYTES, cancelPendingFrames, compact = false,
}) => {
  const streams = new Map<number, Stream>();
  const assembler = createFragmentAssembler();
  const known = createKnownChunks();
  const heads = createRequestHeadReader();
  const limits = { bytes: 0, pending: 0 };
  const timing: Delay = { chunk, finite: new Set(), silent: new Set(), heartbeat: HEARTBEAT_WAIT_MS, next: NEXT_FRAME_WAIT_MS };
  let closed = false;
  async function send(id: number, type: TunnelFrameTypeValue, payload: Uint8Array, more = false, hint?: number) {
    if (closed) return;
    const data = encodeTunnelFrame(type, id, payload, more);
    const buffer = data.buffer instanceof ArrayBuffer ? Buffer.from(data.buffer, data.byteOffset, data.byteLength) : Buffer.from(data);
    const wait = delay(timing, id, type, types, buffer, hint);
    if (wait !== null) await sendFrame(new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength), wait);
  }
  const json = <Payload>(id: number, type: TunnelFrameTypeValue, value: Payload) => send(id, type, encodeJsonPayload(value));
  const abort = (id: number, reason: string) => json(id, types.StreamAbort, { reason });
  function drop(id: number) {
    const stream = streams.get(id);
    if (stream?.kind === 'ws') stream.deflater?.close();
    streams.delete(id);
    timing.finite.delete(id);
    assembler.dropStream(id);
  }
  function cancel(id: number, reason: string) {
    const stream = streams.get(id);
    if (!stream) return;
    drop(id);
    cancelPendingFrames?.(id);
    if (stream.kind === 'ws') safely(() => stream.socket.terminate());
    else {
      safely(() => stream.upload?.error(new Error(reason)));
      stream.abort.abort();
    }
  }
  async function write(id: number, stream: Stream, type: TunnelFrameTypeValue, data: Uint8Array, wait?: number) {
    const pieces = chunkPayload(data, chunk);
    const group = Math.max(1, Math.floor(MAX_TUNNEL_PAYLOAD_BYTES / chunk));
    for (let offset = 0; offset < pieces.length; offset += group) {
      while (!closed && streams.get(id) === stream && getBufferedAmount() > 4194304) await sleep(20);
      if (closed || streams.get(id) !== stream) return;
      await Promise.all(pieces.slice(offset, offset + group).map((part, i) =>
        send(id, type, part, stream.kind === 'ws' && offset + i + 1 < pieces.length, wait)));
    }
  }
  async function request(id: number, payload: Uint8Array) {
    let head: ReturnType<typeof heads.read>;
    try { head = compact ? heads.read(payload) : decodeJsonPayload(payload, accepts(http)); }
    catch (error) { return abort(id, message(error, 'malformed request')); }
    if ('x-openchamber-tunnel-no-answer' in head.headers) timing.silent.add(id);
    const pathname = head.path.startsWith('/') ? new URL(`http://127.0.0.1${head.path}`).pathname : '';
    if (!allowed(pathname, null)) {
      drop(id);
      await json(id, types.HttpResponse, { status: 403, headers: { 'content-type': 'application/json' } });
      await json(id, types.HttpBody, { error: denied, reason: denied, source: 'relay-tunnel-host' });
      return send(id, types.StreamEnd, empty);
    }
    const stream: Http = { kind: 'http', abort: new AbortController() };
    streams.set(id, stream);
    const { signal } = stream.abort;
    const origin = `http://127.0.0.1:${getLocalPort()}`;
    function fail(reason: string) {
      if (streams.get(id) !== stream) return;
      drop(id);
      void abort(id, reason);
    }
    async function forward(body: Parameters<typeof relayRequest>[5]) {
      let fallback = 'loopback request failed';
      try {
        const response = await relayRequest(connectionId, compact, origin, pathname, head, body, signal);
        if (closed || signal.aborted) { await response.body?.cancel(); return; }
        fallback = 'loopback response failed';
        let wait: number | undefined;
        const result = await relayResponse(response, head, compact, known, signal, ms => { wait = ms; });
        await json(id, types.HttpResponse, { status: response.status, headers: result.headers });
        if (result.body) for await (const data of result.body) {
          if (closed || signal.aborted) return;
          await write(id, stream, types.HttpBody, data, wait);
        }
        if (streams.get(id) !== stream) return;
        drop(id);
        await send(id, types.StreamEnd, empty);
      } catch (error) { fail(message(error, fallback)); }
    }
    if (['GET', 'HEAD'].includes(head.method.toUpperCase())) await forward(null);
    else stream.upload = relayUpload(bodyDeliveryTimeoutMs, head.hasBody === true, body => { void forward(body); }, fail);
  }
  function dial(id: number, payload: Uint8Array) {
    let target;
    try { target = decodeJsonPayload(payload, accepts(open)); }
    catch (error) { void abort(id, message(error, 'malformed ws open')); return; }
    if (!isAllowedRelayWebSocketPath(target.path)) { void abort(id, denied); return; }
    const url = `ws://127.0.0.1:${getLocalPort()}${target.path}${target.query ? `?${target.query}` : ''}`;
    const headers = ingress(connectionId, `http://127.0.0.1:${getLocalPort()}`);
    let socket: WebSocket;
    try { socket = new WebSocket(url, target.protocols, { headers, maxPayload: 16777216 }); }
    catch (error) { void abort(id, message(error, 'ws dial failed')); return; }
    const deflater = compact && EVENT_WS_PATH.test(target.path) ? createStreamDeflater() : null;
    const stream: Ws = { kind: 'ws', socket, deflater };
    streams.set(id, stream);
    let opened = false;
    let pending = 0;
    let chain = Promise.resolve();
    const current = () => streams.get(id) === stream;
    function stop(reason: string) { cancel(id, reason); void abort(id, reason); }
    socket.on('open', () => {
      if (!current()) return;
      opened = true;
      const details: Opened = {};
      if (socket.protocol) details.protocol = socket.protocol;
      if (deflater) details.deflate = true;
      void json(id, types.WsOpened, details);
    });
    socket.on('message', (data, binary) => {
      if (!current() || closed) return;
      const bytes = new Uint8Array(Array.isArray(data) ? Buffer.concat(data) : data);
      if (!quota(limits, bytes.length, true)) { stop('upstream WebSocket exceeded downstream queue limit'); return; }
      pending++;
      if (!process.versions.bun) socket.pause();
      chain = chain.then(async () => {
        if (deflater && !binary) await write(id, stream, types.WsText, await deflater.flush(bytes), deflatedWaitMs(bytes));
        else await write(id, stream, binary ? types.WsBinary : types.WsText, bytes);
      }).catch(() => stop('upstream WebSocket forwarding failed')).finally(() => {
        quota(limits, bytes.length, false);
        pending--;
        if (!process.versions.bun && !pending && current() && socket.readyState === WebSocket.OPEN) socket.resume();
      });
    });
    socket.on('close', (code, data) => {
      void chain.then(async () => {
        if (!current()) return;
        drop(id);
        const reason = data?.toString() ?? '';
        if (opened) await json(id, types.WsClose, { code: code || 1000, reason });
        else await abort(id, reason || `upstream ws closed (${code || 'no code'})`);
      });
    });
    socket.on('error', error => {
      if (!current() || opened) return;
      drop(id);
      safely(() => socket.terminate());
      void abort(id, error.message ?? 'upstream ws error');
    });
  }
  return {
    async handleFrame(data) {
      if (closed) return;
      const frame = decodeTunnelFrame(data);
      const { streamId: id, frameType: type, payload } = frame;
      const stream = streams.get(id);
      if (type === types.HttpRequest || type === types.WsOpen) {
        if (stream) { cancel(id, 'duplicate stream id'); void abort(id, 'duplicate stream id'); }
        else if (type === types.HttpRequest) void request(id, payload);
        else dial(id, payload);
      } else if (type === types.WsText || type === types.WsBinary) {
        const body = assembler.push({ ...frame, frameType: type });
        if (!body || stream?.kind !== 'ws' || stream.socket.readyState !== WebSocket.OPEN) return;
        if (type === types.WsBinary) stream.socket.send(body, { binary: true });
        else stream.socket.send(Buffer.from(body).toString());
      } else if (type === types.WsClose && stream?.kind === 'ws') {
        drop(id);
        cancelPendingFrames?.(id);
        let end = { code: 1000, reason: '' };
        safely(() => { end = closing.parse(JSON.parse(Buffer.from(payload).toString())); });
        try {
          if (!process.versions.bun) stream.socket.resume();
          stream.socket.close(end.code, end.reason);
        } catch { stream.socket.terminate(); }
      } else if (type === types.StreamAbort) cancel(id, 'aborted by client');
      else if (type === types.HttpBody && stream?.kind === 'http') safely(() => stream.upload?.enqueue(payload.slice()));
      else if (type === types.StreamEnd && stream?.kind === 'http') safely(() => stream.upload?.close());
      else if (type === types.KnownChunks && compact) known.add(payload);
      else if (type === types.Ping) await send(id, types.Pong, empty);
    },
    close() {
      closed = true;
      for (const id of streams.keys()) cancel(id, 'connection closed');
    },
    get streamCount() { return streams.size; },
  };
};
