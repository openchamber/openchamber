import { z } from 'zod';
import { createHostHandshake, RelayCloseCode } from './lib/relay/e2ee.js';
import { createDownstreamScheduler, DOWNSTREAM_CHUNK_BYTES } from './lib/relay/downstream-scheduler.js';
import { createTunnelHost } from './lib/relay/tunnel-host.js';
import { createOutboundFrameBatcher, decodeDeliveryAck, decodeFrameBatch, decodeTunnelFrame,
  encodeFrameBatch, TunnelFrameType } from './lib/relay/tunnel-codec.js';
import type { RelayHostOptions } from '../contracts/lib/relay/host-client.js';
import type { EstablishedChannelCrypto } from '@openchamber/ui/src/lib/relay/handshake.ts';

export type Socket = ReturnType<NonNullable<RelayHostOptions['createSocket']>>;
const retired = z.object({ type: z.literal('relay-retire'), code: z.number().int(), reason: z.string().catch('') });
export function retireMessage(raw: string) {
  try { return retired.safeParse(JSON.parse(raw)).data; } catch { return undefined; }
}
type Options = {
  id: string; socket: Socket; options: RelayHostOptions; windowMs: number;
  current: () => boolean; remove: (code: number, reason: string) => void; warn: (label: string, error: Error) => void;
};
export function bindRelayData({ id, socket, options, windowMs, current, remove, warn }: Options) {
  const { batch = true, flowControl, compact, identity, logger = console } = options;
  const handshake = createHostHandshake(identity.hostEncPrivateKey, { batch, flowControl, compact });
  let sending = Promise.resolve();
  let input = Promise.resolve();
  let tunnel: ReturnType<typeof createTunnelHost> | undefined;
  let scheduler: ReturnType<typeof createDownstreamScheduler<ArrayBuffer>> | undefined;
  let batcher: ReturnType<typeof createOutboundFrameBatcher> | undefined;
  let crypto: EstablishedChannelCrypto | undefined;
  let grouped = false;
  let last = Date.now();
  const ready = () => current() && socket.readyState === 1;
  function fail(reason: string, code: number = RelayCloseCode.ChannelFailure) {
    logger.warn(`[Relay] data channel failed connectionId=${id} reason=${reason}`);
    remove(code, reason);
  }
  function send(data: Uint8Array) {
    sending = sending.then(async () => {
      if (!ready() || !crypto) return;
      const encrypted = await crypto.encryptor.encrypt(data);
      if (ready()) socket.send(encrypted, { binary: true });
    }).catch(error => { warn('host-data send failed', error); fail('send failed'); });
    return sending;
  }
  function start(controlled: boolean, compact: boolean) {
    if (controlled) {
      scheduler = createDownstreamScheduler<ArrayBuffer>({
        maxBatchFrames: grouped ? 32 : 1, onError: () => fail('downstream queue failed'),
        sendBatch: frames => send(grouped ? encodeFrameBatch(frames) : frames[0]),
      });
    } else if (grouped) {
      batcher = createOutboundFrameBatcher({ windowMs, sendBatch: frames => send(encodeFrameBatch(frames)) });
    }
    tunnel = createTunnelHost({
      connectionId: id, compact, getLocalPort: options.getLocalPort ?? (() => options.localPort),
      getBufferedAmount: () => socket.bufferedAmount,
      responseChunkBytes: controlled ? DOWNSTREAM_CHUNK_BYTES : undefined,
      cancelPendingFrames: stream => scheduler?.cancel(stream),
      sendFrame(data, wait) {
        if (!ready()) return;
        if (scheduler) return scheduler.send(data, wait);
        if (batcher) batcher.enqueue(data);
        else return send(data);
      },
    });
  }
  async function receive(data: Buffer, binary: boolean) {
    const retirement = !binary && retireMessage(data.toString());
    if (retirement) {
      if (current()) remove(1000, retirement.reason);
      else socket.close(1000);
      return;
    }
    if (!current()) return;
    last = Date.now();
    if (!binary) {
      const result = await handshake.handleText(data.toString());
      if (!current()) return;
      if (result.type === 'send-text') socket.send(result.text);
      if (result.type === 'fail') fail(result.reason, result.closeCode);
      if (result.type === 'established') {
        crypto = result.channel;
        grouped = result.batch;
        start(result.flowControl, result.compact);
        if (result.replyText) socket.send(result.replyText);
      }
      return;
    }
    if (!crypto || !tunnel) { fail('binary frame before handshake'); return; }
    let raw;
    try { raw = await crypto.decryptor.decrypt(new Uint8Array(data)); }
    catch { fail('frame decryption failed'); return; }
    try {
      for (const part of grouped ? decodeFrameBatch(raw) : [raw]) {
        if (!current()) return;
        const frame = decodeTunnelFrame(part);
        if (frame.frameType !== TunnelFrameType.DeliveryAck) {
          void tunnel.handleFrame(part).catch(() => fail('invalid tunnel frame'));
        } else {
          if (!scheduler || frame.streamId || frame.hasMoreFragments) throw new Error('unexpected delivery acknowledgement');
          scheduler.acknowledge(decodeDeliveryAck(frame.payload));
        }
      }
    } catch (error) {
      if (error instanceof Error) warn('tunnel frame handling failed', error);
      fail('invalid tunnel frame');
    }
  }
  socket.on('message', (data, binary) => {
    input = input.then(() => receive(data, binary)).catch(error => {
      warn('data socket message failed', error);
      fail('internal error');
    });
  });
  return {
    idle: (now: number) => now - last > 90000,
    close() { batcher?.dispose(); scheduler?.close(); tunnel?.close(); },
  };
}
