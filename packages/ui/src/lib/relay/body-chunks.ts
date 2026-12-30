import { delay } from '../timing/delay';

const MIN_CHUNK_BYTES = 1024;
const MAX_CHUNK_BYTES = 16 * 1024;
const BOUNDARY_SHIFT = 20;
const WARMUP_BYTES = 32;
const CHUNK_HASH_BYTES = 6;
const DIGEST_BYTES = 32;
const BYTES_PER_TASK = 256 * 1024;

const GEAR = (() => {
  const table = new Uint32Array(256);
  let state = 0x9e3779b9;
  for (let index = 0; index < table.length; index += 1) {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    table[index] = state >>> 0;
  }
  return table;
})();

export class BodyChunkError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BodyChunkError';
  }
}

export interface BodyChunks {
  ends: number[];
  hashes: number[];
}

const chunkEnd = (bytes: Uint8Array, start: number): number => {
  const limit = Math.min(bytes.length, start + MAX_CHUNK_BYTES);
  let hash = 0;
  const firstBoundary = start + MIN_CHUNK_BYTES;
  for (let index = firstBoundary - WARMUP_BYTES; index < limit; index += 1) {
    hash = ((hash << 1) + GEAR[bytes[index]]) | 0;
    if (index >= firstBoundary && (hash >>> BOUNDARY_SHIFT) === 0) return index + 1;
  }
  return limit;
};

const chunkHash = (bytes: Uint8Array, start: number, end: number): number => {
  let left = 0x243f6a88 ^ (end - start);
  let right = 0x85a308d3;
  for (let index = start; index < end; index += 1) {
    const byte = bytes[index];
    left = Math.imul(left ^ byte, 0x9e3779b1);
    right = Math.imul(right ^ byte, 0x5f356495);
  }
  left = Math.imul(left ^ (left >>> 16), 0x85ebca6b) ^ Math.imul(right ^ (right >>> 13), 0xc2b2ae35);
  right = Math.imul(right ^ (right >>> 16), 0x85ebca6b) ^ Math.imul(left ^ (left >>> 13), 0xc2b2ae35);
  return (left >>> 0) * 0x10000 + (right >>> 16);
};

export const splitBody = async (bytes: Uint8Array, pause: () => Promise<void> = () => delay(0)): Promise<BodyChunks> => {
  const ends: number[] = [];
  const hashes: number[] = [];
  let pauseAt = BYTES_PER_TASK;
  for (let start = 0; start < bytes.length;) {
    if (start >= pauseAt) {
      pauseAt = start + BYTES_PER_TASK;
      await pause();
    }
    const end = chunkEnd(bytes, start);
    ends.push(end);
    hashes.push(chunkHash(bytes, start, end));
    start = end;
  }
  return { ends, hashes };
};

export const encodeChunkHashes = (hashes: readonly number[]): Uint8Array<ArrayBuffer> => {
  const out = new Uint8Array(hashes.length * CHUNK_HASH_BYTES);
  const view = new DataView(out.buffer);
  hashes.forEach((hash, index) => {
    view.setUint32(index * CHUNK_HASH_BYTES, Math.floor(hash / 0x10000));
    view.setUint16(index * CHUNK_HASH_BYTES + 4, hash % 0x10000);
  });
  return out;
};

export const decodeReusedBody = async (
  payload: Uint8Array,
  readChunks: (first: number, count: number) => Promise<Uint8Array[]>,
): Promise<Uint8Array<ArrayBuffer>> => {
  let offset = DIGEST_BYTES;
  const readNumber = (): number => {
    let value = 0;
    let scale = 1;
    for (;;) {
      if (offset >= payload.length || scale > 2 ** 42) throw new BodyChunkError('reused body is truncated');
      const byte = payload[offset];
      offset += 1;
      value += (byte & 0x7f) * scale;
      if (byte < 0x80) return value;
      scale *= 128;
    }
  };
  const pieces: Uint8Array[] = [];
  let total = 0;
  while (offset < payload.length) {
    const tag = readNumber();
    const count = Math.floor(tag / 2);
    const next = tag % 2 === 0
      ? [payload.subarray(offset, offset + count)]
      : await readChunks(readNumber(), count);
    if (tag % 2 === 0) {
      if (next[0].length !== count) throw new BodyChunkError('reused body is truncated');
      offset += count;
    }
    for (const piece of next) {
      pieces.push(piece);
      total += piece.length;
    }
  }
  const body = new Uint8Array(total);
  let at = 0;
  for (const piece of pieces) {
    body.set(piece, at);
    at += piece.length;
  }
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', body));
  if (digest.some((byte, index) => byte !== payload[index])) throw new BodyChunkError('reused body does not match');
  return body;
};
