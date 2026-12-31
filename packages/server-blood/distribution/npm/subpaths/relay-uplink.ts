import { binding } from './native.js';
import { TunnelFrameType as types, createFragmentAssembler, createOutboundFrameBatcher, createStreamIdAllocator,
  decodeFrameBatch, decodeTunnelFrame, encodeDeliveryAck, encodeFrameBatch, encodeTunnelFrame, frameStreamId } from './lib/relay/tunnel-codec.js';
import type { ActiveChannel } from '../contracts/lib/relay/tunnel-streams.js';
import type { TunnelWireSocket } from '../contracts/lib/relay/tunnel-client.js';

type EstablishedChannelCrypto = {
  encryptor: { encrypt(plaintext: Uint8Array): Promise<Uint8Array> };
  decryptor: { decrypt(ciphertext: Uint8Array<ArrayBuffer>): Promise<Uint8Array> };
};
type State = { queue: Uint8Array[][]; size: number; flow: boolean; received: number; ack: number; sent: number };
const update = binding<(state: State, batch: Uint8Array[] | null, id?: number, parse?: typeof frameStreamId) => void>('account.uplinkQueue');
const flow = binding<(state: State, frame: ReturnType<typeof decodeTunnelFrame> | null, constants: typeof types, lengthOrTime: number) =>
  string | null>('account.uplinkFlow');
const bytes = (data: Uint8Array) => data.buffer instanceof ArrayBuffer
  ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : data.slice();
const empty = new Uint8Array();
export function attachRelayChannel(wire: TunnelWireSocket, crypto: EstablishedChannelCrypto, batch: boolean,
  controlled: boolean, timeout: number, fail: (error: Error) => void, sent: number) {
  const state: State = { queue: [], size: 0, flow: controlled, received: 0, ack: 0, sent };
  const deliveries = new WeakMap<Uint8Array, () => void>();
  const ids = createStreamIdAllocator();
  let busy = false;
  let written = 0;
  let last = Date.now();
  let deadline: NodeJS.Timeout | undefined;
  let timer: NodeJS.Timeout | undefined;
  async function pump() {
    if (busy) return;
    busy = true;
    try {
      while (state.queue.length && !channel.dead) {
        const frames = state.queue.shift();
        if (!frames?.length) continue;
        try {
          const ciphertext = await crypto.encryptor.encrypt(batch ? encodeFrameBatch(frames) : frames[0]);
          if (channel.dead) return;
          state.sent = Date.now();
          wire.send(bytes(ciphertext));
          written += ciphertext.length;
        } finally { for (const data of frames) state.size -= data.length; }
        for (const data of frames) deliveries.get(data)?.();
      }
    } catch { fail(new Error('relay encrypt/send failed')); }
    finally { busy = false; }
  }
  function enqueue(frames: Uint8Array[]) {
    update(state, frames);
    void pump();
  }
  const batcher = batch ? createOutboundFrameBatcher({ defer: setImmediate, sendBatch: enqueue }) : null;
  function track(data: Uint8Array) {
    const until = Date.now() + timeout;
    let target: number | undefined;
    deliveries.set(data, () => { target = written; });
    function check() {
      if (channel.dead || (target !== undefined && written - (wire.bufferedAmount ?? 0) >= target)) return;
      if (Date.now() < until) { setTimeout(check, 20).unref(); return; }
      try { wire.terminate?.(); } finally { fail(new Error('relay could not deliver a stream abort')); }
    }
    check();
  }
  const assembler = createFragmentAssembler();
  const channel: ActiveChannel = {
    streams: new Map(), nextStreamId: () => ids.next(), dead: false,
    assembler: {
      dropStream: id => assembler.dropStream(id),
      push(frame) {
        const { frameType } = frame;
        if (frameType !== types.WsBinary && frameType !== types.WsText) throw new Error('unexpected fragmented tunnel frame');
        const complete = assembler.push({ ...frame, frameType });
        return complete && bytes(complete);
      },
    },
    pendingBytes: () => state.size + (wire.bufferedAmount ?? 0),
    send(data) {
      if (channel.dead) return;
      if (batcher) batcher.enqueue(data);
      else enqueue([data]);
    },
    abortStream(id, data) {
      if (channel.dead) return;
      batcher?.dropStream(id);
      update(state, null, id, frameStreamId);
      track(data);
      channel.send(data);
    },
  };
  function ping() {
    if (channel.dead) return;
    const silent = Date.now() - last;
    timer = setTimeout(ping, silent > 0 && silent < 35000 ? 35000 - silent : 35000).unref();
    if (silent < 35000) return;
    channel.send(bytes(encodeTunnelFrame(types.Ping, 0, empty)));
    deadline ??= setTimeout(() => fail(new Error('relay keepalive timeout')), 15000).unref();
  }
  async function receive(data: Uint8Array<ArrayBuffer>) {
    const raw = await crypto.decryptor.decrypt(data);
    for (const part of batch ? decodeFrameBatch(raw) : [raw]) {
      if (channel.dead) return;
      const frame = decodeTunnelFrame(part);
      const action = flow(state, frame, types, part.length);
      last = Date.now();
      clearTimeout(deadline);
      deadline = undefined;
      if (!action) continue;
      const { streamId, frameType } = frame;
      if (action === 'pong') {
        channel.send(bytes(encodeTunnelFrame(types.Pong, streamId, empty)));
        continue;
      }
      if (action !== 'assemble' && action !== 'pass') throw new Error(action);
      const payload = action === 'assemble' ? channel.assembler.push({ ...frame, payload: bytes(frame.payload) }) : frame.payload;
      if (payload) channel.streams.get(streamId)?.handleFrame(frameType, bytes(payload));
    }
    if (!channel.dead && flow(state, null, types, Date.now()) === 'ack') {
      channel.send(bytes(encodeTunnelFrame(types.DeliveryAck, 0, encodeDeliveryAck(state.ack))));
    }
  }
  function dispose(error: Error) {
    clearTimeout(deadline);
    clearTimeout(timer);
    batcher?.dispose();
    channel.dead = true;
    const handlers = Array.from(channel.streams.values());
    channel.streams.clear();
    for (const handler of handlers) {
      try { handler.fail(error); } catch { continue; }
    }
  }
  ping();
  return { channel, receive, dispose };
}
