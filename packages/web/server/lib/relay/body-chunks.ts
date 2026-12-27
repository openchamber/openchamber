import { createHash } from 'node:crypto';

const MIN_CHUNK_BYTES = 1024;
const MAX_CHUNK_BYTES = 16 * 1024;
const BOUNDARY_SHIFT = 20;
const WARMUP_BYTES = 32;
const CHUNK_HASH_BYTES = 6;
const MAX_KNOWN_CHUNKS = 16_384;
const MIN_REUSED_BYTES = 2048;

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

const chunkEnd = (bytes: Uint8Array, start: number) => {
  const limit = Math.min(bytes.length, start + MAX_CHUNK_BYTES);
  let hash = 0;
  const firstBoundary = start + MIN_CHUNK_BYTES;
  for (let index = firstBoundary - WARMUP_BYTES; index < limit; index += 1) {
    hash = ((hash << 1) + (GEAR[bytes[index] ?? 0] ?? 0)) | 0;
    if (index >= firstBoundary && (hash >>> BOUNDARY_SHIFT) === 0) return index + 1;
  }
  return limit;
};

const chunkHash = (bytes: Uint8Array, start: number, end: number) => {
  let left = 0x243f6a88 ^ (end - start);
  let right = 0x85a308d3;
  for (let index = start; index < end; index += 1) {
    const byte = bytes[index] ?? 0;
    left = Math.imul(left ^ byte, 0x9e3779b1);
    right = Math.imul(right ^ byte, 0x5f356495);
  }
  left = Math.imul(left ^ (left >>> 16), 0x85ebca6b) ^ Math.imul(right ^ (right >>> 13), 0xc2b2ae35);
  right = Math.imul(right ^ (right >>> 16), 0x85ebca6b) ^ Math.imul(left ^ (left >>> 13), 0xc2b2ae35);
  return (left >>> 0) * 0x10000 + (right >>> 16);
};

export const splitBody = (bytes: Uint8Array) => {
  const ends: number[] = [];
  const hashes: number[] = [];
  for (let start = 0; start < bytes.length;) {
    const end = chunkEnd(bytes, start);
    ends.push(end);
    hashes.push(chunkHash(bytes, start, end));
    start = end;
  }
  return { ends, hashes };
};

const numberBytes = (value: number) => {
  const out: number[] = [];
  let rest = value;
  while (rest >= 0x80) {
    out.push((rest % 0x80) | 0x80);
    rest = Math.floor(rest / 0x80);
  }
  out.push(rest);
  return Buffer.from(out);
};

export const createKnownChunks = () => {
  const known = new Map<number, number>();
  let count = 0;

  const add = (payload: Uint8Array) => {
    if (payload.length % CHUNK_HASH_BYTES !== 0) throw new Error('invalid known chunk list');
    const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
    for (let offset = 0; offset < payload.length && count < MAX_KNOWN_CHUNKS; offset += CHUNK_HASH_BYTES) {
      const hash = view.getUint32(offset) * 0x10000 + view.getUint16(offset + 4);
      if (!known.has(hash)) known.set(hash, count);
      count += 1;
    }
  };

  const encode = (body: Uint8Array): Buffer | null => {
    if (known.size === 0) return null;
    const { ends, hashes } = splitBody(body);
    const parts: Uint8Array[] = [createHash('sha256').update(body).digest()];
    let reused = 0;
    let literalStart = 0;
    let runFirst = 0;
    let runCount = 0;
    const flushLiteral = (end: number) => {
      if (end > literalStart) parts.push(numberBytes((end - literalStart) * 2), body.subarray(literalStart, end));
    };
    const flushRun = () => {
      if (runCount > 0) parts.push(numberBytes(runCount * 2 + 1), numberBytes(runFirst));
      runCount = 0;
    };
    let start = 0;
    hashes.forEach((hash, index) => {
      const end = ends[index] ?? body.length;
      const position = known.get(hash);
      if (position === undefined) {
        flushRun();
      } else {
        if (runCount > 0 && position === runFirst + runCount) {
          runCount += 1;
        } else {
          flushRun();
          flushLiteral(start);
          runFirst = position;
          runCount = 1;
        }
        reused += end - start;
        literalStart = end;
      }
      start = end;
    });
    flushRun();
    flushLiteral(body.length);
    return reused >= MIN_REUSED_BYTES ? Buffer.concat(parts) : null;
  };

  return { add, encode };
};
