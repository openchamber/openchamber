import { isUtf8 } from 'node:buffer';
import { binding } from '../../native.js';

export type TextEncoding = 'utf-8' | 'windows-1252' | 'unknown';
export class UnencodableCharacterError extends Error {
  constructor(readonly encoding: TextEncoding, readonly character: string) {
    super(`${encoding} cannot store "${character}"`);
  }
}
export class EncodingChangedError extends Error {
  constructor() { super('The file changed to another text encoding since it was read'); }
}
export class UnknownEncodingError extends Error {
  constructor() { super('The file is not UTF-8 and its encoding is not recognized'); }
}

const windows = binding<(bytes: string, detect: boolean) => string | null>('fs.windows');
const encode = binding<(text: string) => string | number>('fs.encode');
const view = (bytes: Uint8Array) => Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
export function detectTextEncoding(bytes: Uint8Array): TextEncoding {
  if (isUtf8(bytes)) return 'utf-8';
  return windows(view(bytes).toString('latin1'), true) === null ? 'unknown' : 'windows-1252';
}
export function decodeText(bytes: Uint8Array, encoding: TextEncoding) {
  const buffer = view(bytes);
  if (encoding === 'windows-1252') return windows(buffer.toString('latin1'), false) ?? buffer.toString();
  return buffer.toString();
}
export function decodeDetectedText(bytes: Uint8Array) {
  return decodeText(bytes, detectTextEncoding(bytes));
}
export function encodeText(text: string, encoding: TextEncoding) {
  if (encoding === 'utf-8') return Buffer.from(text);
  if (encoding !== 'windows-1252') throw new UnknownEncodingError();
  const result = encode(text);
  if (typeof result === 'number') throw new UnencodableCharacterError(encoding, String.fromCodePoint(text.codePointAt(result)!));
  return Buffer.from(result, 'latin1');
}
export function resolveWriteEncoding(existing: Uint8Array | null, expected?: TextEncoding) {
  if (!existing) return expected ?? 'utf-8';
  const actual = detectTextEncoding(existing);
  if (!expected || expected === actual) return actual;
  if (existing.every(byte => byte < 128)) return expected;
  throw new EncodingChangedError();
}
