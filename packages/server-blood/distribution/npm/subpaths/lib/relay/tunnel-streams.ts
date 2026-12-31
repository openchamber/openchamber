import { createGunzip } from 'node:zlib';
import { z } from 'zod';
import { abortError, textDecoder, textEncoder, toError } from '@openchamber/ui/src/lib/relay/tunnelSocket.ts';
import { isHttpResponsePayload, isStreamAbortPayload, isWsClosePayload, TUNNEL_PARSE_BASE } from '@openchamber/ui/src/lib/relay/tunnel-payloads.ts';
import { binding } from '../../native.js';
import { TunnelFrameType as frame, chunkPayload, decodeJsonPayload, encodeFragmentedMessage, encodeJsonPayload, encodeTunnelFrame as encode } from './tunnel-codec.js';
import { isString as isText } from '../shared/guards.js';
import type { ActiveChannel, RelayTunnelSocket, TunnelBody, createTunnelFetch as Fetch, createTunnelSocketOpener as Open } from '../../../contracts/lib/relay/tunnel-streams.js';
export type * from '../../../contracts/lib/relay/tunnel-streams.js';
export { abortError, toError, isText };
export const MAX_UNREAD_BODY_BYTES = 16 * 1024 * 1024;
const text = z.string();
const opened = z.object({ protocol: text });
type Bytes = Uint8Array<ArrayBuffer>;
function wireBytes(bytes: Uint8Array): Bytes {
  return bytes.buffer instanceof ArrayBuffer ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength) : bytes.slice();
}
const encodeTunnelFrame = (...args: Parameters<typeof encode>) => wireBytes(encode(...args));
const empty = new Uint8Array();
const step = binding<(types: typeof frame, type: number, socket: boolean, open: boolean) =>
  'head' | 'body' | 'end' | 'premature' | 'abort' | 'open' | 'close' | 'text' | 'binary' | null>('account.streamStep');
const encoding = binding<(head: { status: number; headers: Record<string, string> }) => 'gzip' | 'plain' | null>('account.streamResponse');
function attempt<T>(task: () => T, fallback: T) {
  try { return task(); } catch { return fallback; }
}
function reason(bytes: Bytes, fallback: string) {
  return attempt(() => decodeJsonPayload(bytes, isStreamAbortPayload).reason, fallback);
}
function release(channel: ActiveChannel, id: number) {
  channel.streams.delete(id);
  channel.assembler.dropStream(id);
}
function chunks(body: TunnelBody | null | undefined) {
  if (body == null) return null;
  if (isText(body)) return [textEncoder.encode(body)];
  if (body instanceof ArrayBuffer) return [new Uint8Array(body.slice(0))];
  if (body instanceof Uint8Array) return [body];
  if (body instanceof ReadableStream) return body.values({ preventCancel: true });
  return body;
}
function responseSink(controller: ReadableStreamDefaultController<Uint8Array>, gzip: boolean, max: number, overflow: () => void) {
  function push(data: Uint8Array) {
    controller.enqueue(data);
    if ((controller.desiredSize ?? 0) < -max) overflow();
  }
  const decoder = gzip ? createGunzip() : null;
  decoder?.on('data', (data: Buffer) => {
    try { push(new Uint8Array(data)); } catch { decoder.destroy(); }
  });
  decoder?.on('end', () => attempt(() => controller.close(), undefined));
  decoder?.on('error', error => attempt(() => controller.error(error), undefined));
  return {
    write(data: Bytes) { if (decoder) decoder.write(data); else push(data); },
    end() { if (decoder) decoder.end(); else controller.close(); },
    fail(error: Error) { decoder?.destroy(); controller.error(error); },
  };
}
export const createTunnelFetch: typeof Fetch = (wait, limit = MAX_UNREAD_BODY_BYTES) => async (input, init = {}) => {
  const url = new URL(String(input), TUNNEL_PARSE_BASE);
  const headers = Object.fromEntries(new Headers(init.headers));
  const method = (init.method ?? 'GET').toUpperCase();
  const body = chunks(init.body);
  const signal = init.signal ?? null;
  if (signal?.aborted) throw abortError();
  const channel = await wait(signal);
  const id = channel.nextStreamId();
  return new Promise<Response>((resolve, reject) => {
    let sink: ReturnType<typeof responseSink> | undefined;
    let done = false;
    function finish() {
      done = true;
      release(channel, id);
      signal?.removeEventListener('abort', abort);
    }
    function notify(reason: string) {
      if (!channel.dead) channel.send(encodeTunnelFrame(frame.StreamAbort, id, encodeJsonPayload({ reason })));
    }
    function fail(error: Error) {
      if (done) return;
      finish();
      if (!sink) reject(error);
      else attempt(() => sink?.fail(error), undefined);
    }
    function abort() { notify('aborted'); fail(abortError()); }
    function overflow() {
      notify('response body overflow');
      fail(new Error(`relay response body left more than ${limit} bytes unread`));
    }
    function respond(payload: Bytes) {
      let head;
      try { head = decodeJsonPayload(payload, isHttpResponsePayload); }
      catch (error) { notify('malformed response head'); fail(toError(error)); return; }
      const format = encoding(head);
      const { ['x-openchamber-tunnel-content-encoding']: _compression, ...headers } = head.headers;
      const stream = format && new ReadableStream<Uint8Array>({
        start(controller) { sink = responseSink(controller, format === 'gzip', limit, overflow); },
        cancel() {
          if (done) return;
          finish();
          notify('response body cancelled');
        },
      }, new ByteLengthQueuingStrategy({ highWaterMark: 0 }));
      resolve(new Response(stream, { status: head.status, headers }));
      if (!stream) finish();
    }
    channel.streams.set(id, {
      handleFrame(type, bytes) {
        if (done) return;
        switch (step(frame, type, false, Boolean(sink))) {
          case 'head': return respond(bytes);
          case 'body': return attempt(() => sink?.write(bytes), undefined);
          case 'end': finish(); return attempt(() => sink?.end(), undefined);
          case 'premature': return fail(new Error('tunnel stream ended before response head'));
          case 'abort': return fail(new Error(reason(bytes, 'stream aborted by host')));
        }
      },
      fail: error => fail(new Error(error.message)),
    });
    signal?.addEventListener('abort', abort, { once: true });
    channel.send(encodeTunnelFrame(frame.HttpRequest, id, encodeJsonPayload({
      method, path: url.pathname, query: url.search.slice(1),
      headers: { ...headers, 'x-openchamber-tunnel-accept-encoding': 'gzip' }, hasBody: body !== null,
    })));
    async function upload() {
      let sent = false;
      if (body) {
        for await (const chunk of body) {
          if (done || channel.dead) return;
          for (const piece of chunkPayload(chunk)) {
            channel.send(encodeTunnelFrame(frame.HttpBody, id, piece));
            sent = true;
          }
        }
      }
      if (done || channel.dead) return;
      if (body && !sent) channel.send(encodeTunnelFrame(frame.HttpBody, id, empty));
      channel.send(encodeTunnelFrame(frame.StreamEnd, id, empty));
    }
    void upload().catch(error => { notify('request body failed'); fail(toError(error)); });
  });
};

export const createTunnelSocketOpener: typeof Open = wait => (target, protocols) => {
  let state = 0;
  let protocol = '';
  let channel: ActiveChannel | undefined;
  let id = 0;
  function close(code: number, reason: string, error = false) {
    if (state === 3) return;
    state = 3;
    if (channel) release(channel, id);
    if (error) attempt(() => socket.onerror?.(), undefined);
    attempt(() => socket.onclose?.({ code, reason }), undefined);
  }
  const socket: RelayTunnelSocket = {
    get readyState() { return state; },
    get protocol() { return protocol; },
    get bufferedAmount() { return channel?.pendingBytes?.() ?? 0; },
    onopen: null, onmessage: null, onerror: null, onclose: null,
    send(data) {
      if (state !== 1 || !channel || channel.dead) throw new Error('relay tunnel socket is not open');
      const type = isText(data) ? frame.WsText : frame.WsBinary;
      const bytes = isText(data) ? textEncoder.encode(data) : data instanceof ArrayBuffer
        ? new Uint8Array(data.slice(0)) : new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice();
      for (const part of encodeFragmentedMessage(type, id, bytes)) channel.send(wireBytes(part));
    },
    close(code = 1000, reason = '') {
      if (state >= 2) return;
      if (state === 1 && channel && !channel.dead) {
        state = 2;
        channel.send(encodeTunnelFrame(frame.WsClose, id, encodeJsonPayload({ code, reason })));
      }
      close(code, reason);
    },
    abort(reason = 'aborted') {
      if (state === 3) return;
      if (channel && !channel.dead && id) {
        const bytes = encodeTunnelFrame(frame.StreamAbort, id, encodeJsonPayload({ reason }));
        if (channel.abortStream) channel.abortStream(id, bytes);
        else channel.send(bytes);
      }
      close(1006, reason);
    },
  };
  function receive(type: number, payload: Bytes) {
    const action = step(frame, type, true, state !== 0);
    if (action === 'open') {
      state = 1;
      protocol = attempt(() => opened.parse(JSON.parse(textDecoder.decode(payload))).protocol, '');
      attempt(() => socket.onopen?.(), undefined);
    } else if (action === 'text' || action === 'binary') {
      const data = action === 'text' ? textDecoder.decode(payload) : payload.slice().buffer;
      attempt(() => socket.onmessage?.({ data }), undefined);
    } else if (action === 'close') {
      const end = attempt(() => decodeJsonPayload(payload, isWsClosePayload), { code: 1000, reason: '' });
      close(end.code, end.reason);
    } else if (action === 'abort') close(1006, reason(payload, 'stream aborted'), true);
  }
  async function connect() {
    let active;
    try { active = await wait(); }
    catch (error) { close(1006, toError(error).message, true); return; }
    if (state === 3) return;
    channel = active;
    id = active.nextStreamId();
    active.streams.set(id, { handleFrame: receive, fail: error => close(1012, error.message, true) });
    const [path, ...parts] = target.split('?');
    const query = parts.join('?');
    active.send(encodeTunnelFrame(frame.WsOpen, id, encodeJsonPayload(protocols?.length ? { path, query, protocols } : { path, query })));
  }
  void connect();
  return socket;
};
