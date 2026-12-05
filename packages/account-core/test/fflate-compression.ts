import { Gunzip, gzipSync } from 'fflate';

import type { Compression } from '../src/index.ts';

export const fflateCompression: Compression = {
  gzip: async (bytes) => gzipSync(bytes),
  gunzip: async (bytes, limit) => {
    const chunks: Uint8Array[] = [];
    let total = 0;
    let finished = false;
    const stream = new Gunzip((chunk, final) => {
      total += chunk.length;
      if (total > limit) throw new Error('Inflated output exceeds the limit');
      chunks.push(chunk);
      if (final) finished = true;
    });
    stream.push(bytes, true);
    if (!finished) throw new Error('Truncated gzip stream');
    const out = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      out.set(chunk, offset);
      offset += chunk.length;
    }
    return out;
  },
};
