import { DEFAULT_BATCH_WINDOW_MS, TunnelCodecError, decodeTunnelFrame as decode } from '@openchamber/ui/src/lib/relay/tunnel-codec.ts';
import { BATCH_FRAME_LENGTH_BYTES, TUNNEL_FRAGMENT_FLAG, TUNNEL_FRAME_HEADER_BYTES, TunnelFrameType as types } from '@openchamber/ui/src/lib/relay/protocol.ts';
import { binding } from '../../native.js';

export { MAX_TUNNEL_PAYLOAD_BYTES } from '@openchamber/ui/src/lib/relay/protocol.ts';
export {
  DEFAULT_BATCH_WINDOW_MS, TunnelCodecError, chunkPayload, createFragmentAssembler, createStreamIdAllocator,
  decodeFrameBatch, decodeJsonPayload, encodeDeliveryAck, encodeFragmentedMessage, encodeFrameBatch, encodeJsonPayload,
  encodeTunnelFrame,
} from '@openchamber/ui/src/lib/relay/tunnel-codec.ts';

export const TunnelFrameType = { ...types, KnownChunks: 14 };
export function decodeDeliveryAck(bytes: Uint8Array) {
  if (bytes.length !== 8) throw new Error('invalid delivery acknowledgement');
  const value = Number(new DataView(bytes.buffer, bytes.byteOffset, 8).getBigUint64(0));
  if (!Number.isSafeInteger(value)) throw new Error('invalid delivery acknowledgement');
  return value;
}

export function frameTypeOf(bytes: Uint8Array) {
  if (!bytes.length) throw new TunnelCodecError('tunnel frame too short');
  return bytes[0] & ~TUNNEL_FRAGMENT_FLAG;
}
export function frameStreamId(bytes: Uint8Array) {
  if (bytes.length < TUNNEL_FRAME_HEADER_BYTES) throw new TunnelCodecError('tunnel frame too short');
  return new DataView(bytes.buffer, bytes.byteOffset).getUint32(1);
}
export function decodeTunnelFrame(bytes: Uint8Array) {
  if (frameTypeOf(bytes) !== TunnelFrameType.KnownChunks) return decode(bytes);
  return {
    frameType: TunnelFrameType.KnownChunks, streamId: frameStreamId(bytes),
    payload: bytes.slice(TUNNEL_FRAME_HEADER_BYTES), hasMoreFragments: Boolean(bytes[0] & TUNNEL_FRAGMENT_FLAG),
  };
}

const drain = binding<(bytes: number, count: number, cost: number, immediate: boolean) => 'split' | 'now' | 'defer' | 'timer'>('account.flush');
type Options = {
  sendBatch: (frames: Uint8Array[]) => void;
  windowMs?: number; now?: () => number; defer?: (flush: () => void) => void;
};

export function createOutboundFrameBatcher(options: Options) {
  const { windowMs = DEFAULT_BATCH_WINDOW_MS, now = () => Date.now() } = options;
  let queue: Uint8Array[] = [];
  let size = 0;
  let last = 0;
  let stream: number | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let deferred = false;
  let closed = false;
  function cancel() {
    clearTimeout(timer);
    timer = undefined;
  }
  function flush() {
    cancel();
    if (!queue.length) return;
    const batch = queue;
    queue = [];
    size = 0;
    last = now();
    options.sendBatch(batch);
  }
  return {
    enqueue(frame: Uint8Array) {
      if (closed) return;
      const body = frameTypeOf(frame) === types.HttpBody;
      const id = frameStreamId(frame);
      const immediate = !body || id !== stream || (!queue.length && now() - last >= windowMs);
      if (body) stream = id;
      const cost = BATCH_FRAME_LENGTH_BYTES + frame.length;
      let action = drain(size, queue.length, cost, immediate);
      if (action === 'split') {
        flush();
        action = drain(size, queue.length, cost, immediate);
      }
      queue.push(frame);
      size += cost;
      if (action === 'now' || (action === 'defer' && !options.defer)) flush();
      else if (action === 'timer') timer ??= setTimeout(flush, windowMs);
      else if (!deferred) {
        deferred = true;
        options.defer?.(() => { deferred = false; flush(); });
      }
    },
    dropStream(id: number) {
      queue = queue.filter(frame => frameStreamId(frame) !== id);
      size = queue.reduce((total, frame) => total + BATCH_FRAME_LENGTH_BYTES + frame.length, 0);
      if (!queue.length) cancel();
    },
    dispose() {
      closed = true;
      queue = [];
      size = 0;
      cancel();
    },
  };
}
