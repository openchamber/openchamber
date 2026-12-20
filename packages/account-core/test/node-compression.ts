import { gunzipSync, gzipSync } from 'node:zlib';

import type { Compression } from '../src/index.ts';

export const nodeCompression: Compression = {
  gzip: async (bytes) => new Uint8Array(gzipSync(bytes)),
  gunzip: async (bytes, limit) => new Uint8Array(gunzipSync(bytes, { maxOutputLength: limit })),
};
