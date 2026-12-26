import { constants, createDeflateRaw } from 'node:zlib';

export const DEFLATED_STREAM_ENCODING = 'deflate-stream';
const SYNC_FLUSH_TAIL_BYTES = 4;

export const createStreamDeflater = () => {
  const deflate = createDeflateRaw();
  let pieces: Buffer[] = [];
  let closed = false;
  let failPending: ((error: Error) => void) | null = null;
  deflate.on('data', (piece: Buffer) => { pieces.push(piece); });
  deflate.on('error', (error) => {
    closed = true;
    failPending?.(error);
  });

  const flush = (bytes: Uint8Array) => new Promise<Uint8Array<ArrayBuffer>>((resolve, reject) => {
    if (closed) {
      reject(new Error('stream deflater is closed'));
      return;
    }
    failPending = reject;
    pieces = [];
    deflate.write(bytes);
    deflate.flush(constants.Z_SYNC_FLUSH, () => {
      failPending = null;
      const flushed = Buffer.concat(pieces);
      resolve(new Uint8Array(flushed.subarray(0, flushed.length - SYNC_FLUSH_TAIL_BYTES)));
    });
  });

  return {
    flush,
    close() {
      if (closed) return;
      closed = true;
      deflate.close();
      failPending?.(new Error('stream deflater is closed'));
      failPending = null;
    },
  };
};
