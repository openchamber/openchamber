import { constants, createDeflateRaw } from 'node:zlib';

export const DEFLATED_STREAM_ENCODING = 'deflate-stream';

export function createStreamDeflater() {
  const stream = createDeflateRaw();
  const chunks: Buffer[] = [];
  let closed = false;
  let pending: ((error: Error) => void) | undefined;
  stream.on('data', chunk => chunks.push(chunk));
  stream.on('error', error => {
    closed = true;
    pending?.(error);
    pending = undefined;
  });

  return {
    async flush(bytes: Uint8Array) {
      if (closed) throw new Error('stream deflater is closed');
      await new Promise<void>((resolve, reject) => {
        pending = reject;
        stream.write(bytes);
        stream.flush(constants.Z_SYNC_FLUSH, resolve);
      });
      pending = undefined;
      return Uint8Array.from(Buffer.concat(chunks.splice(0)).subarray(0, -4));
    },
    close() {
      if (closed) return;
      closed = true;
      stream.close();
      pending?.(new Error('stream deflater is closed'));
      pending = undefined;
    },
  };
}
