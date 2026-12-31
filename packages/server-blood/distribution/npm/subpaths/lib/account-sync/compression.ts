import { promisify } from 'node:util';
import { gzip, gunzip } from 'node:zlib';
import type { Compression } from '@openchamber/account-core';

const compress = promisify(gzip);
const expand = promisify(gunzip);

export const nodeCompression: Compression = {
  async gzip(bytes) {
    return Uint8Array.from(await compress(bytes));
  },
  async gunzip(bytes, limit) {
    return Uint8Array.from(await expand(bytes, { maxOutputLength: limit }));
  },
};
