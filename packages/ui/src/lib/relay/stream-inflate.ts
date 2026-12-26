import { Inflate } from 'fflate';

export const DEFLATED_STREAM_ENCODING = 'deflate-stream';
const SYNC_FLUSH_TAIL = [0x00, 0x00, 0xff, 0xff];

export const createStreamInflater = (): ((flushed: Uint8Array) => Uint8Array<ArrayBuffer>) => {
  let pieces: Uint8Array[] = [];
  const inflate = new Inflate((piece) => { pieces.push(piece); });
  return (flushed) => {
    pieces = [];
    const input = new Uint8Array(flushed.length + SYNC_FLUSH_TAIL.length);
    input.set(flushed);
    input.set(SYNC_FLUSH_TAIL, flushed.length);
    inflate.push(input);
    const out = new Uint8Array(pieces.reduce((total, piece) => total + piece.length, 0));
    let offset = 0;
    for (const piece of pieces) {
      out.set(piece, offset);
      offset += piece.length;
    }
    return out;
  };
};
