import { crc32 } from 'node:zlib';
import { binding } from '../../native.js';

const strip = binding<(view: Buffer, buffer: typeof Buffer, crc: typeof crc32) => Buffer>('theme.stripImage');
export function stripImageMetadata(bytes: Uint8Array): Uint8Array {
  const view = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const cleaned = strip(view, Buffer, crc32);
  return cleaned === view ? bytes : new Uint8Array(cleaned);
}
