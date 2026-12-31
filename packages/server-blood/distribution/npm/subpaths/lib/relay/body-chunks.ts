import { createHash } from 'node:crypto';
import { binding } from '../../native.js';
import type * as Chunks from '../../../contracts/lib/relay/body-chunks.js';

type Known = Map<number, number>;
const split = binding<(body: string) => ReturnType<typeof Chunks.splitBody>>('account.splitBody');
const add = binding<(payload: string, known: Known, count: number) => number>('account.chunkList');
const delta = binding<(body: string, known: Known) => string | null>('account.chunkDelta');
const encode = (data: Uint8Array) => Buffer.from(data.buffer, data.byteOffset, data.byteLength).toString('base64');
export const splitBody: typeof Chunks.splitBody = bytes => split(encode(bytes));
export const createKnownChunks: typeof Chunks.createKnownChunks = () => {
  const known: Known = new Map();
  let count = 0;
  return {
    add(payload) { count = add(encode(payload), known, count); },
    encode(body) {
      if (!known.size) return null;
      const value = delta(encode(body), known);
      if (value === null) return null;
      return Buffer.concat([createHash('sha256').update(body).digest(), Buffer.from(value, 'base64')]);
    },
  };
};
