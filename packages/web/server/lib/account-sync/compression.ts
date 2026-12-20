import { promisify } from 'node:util';
import { gunzip, gzip } from 'node:zlib';

import type { Compression } from '@openchamber/account-core';

const gzipAsync = promisify(gzip);
const gunzipAsync = promisify(gunzip);

export const nodeCompression: Compression = {
  gzip: async (bytes) => new Uint8Array(await gzipAsync(bytes)),
  gunzip: async (bytes, limit) => new Uint8Array(await gunzipAsync(bytes, { maxOutputLength: limit })),
};
