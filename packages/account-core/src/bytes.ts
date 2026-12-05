import { fail } from './errors.ts';

const BASE64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const BASE64URL_INDEX = new Map([...BASE64URL].map((char, index) => [char, index]));
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

export const utf8 = (text: string): Uint8Array => encoder.encode(text);

export const fromUtf8 = (bytes: Uint8Array): string => {
  try {
    return decoder.decode(bytes);
  } catch (error) {
    return fail('unsupported-format', 'Bytes are not valid UTF-8', error instanceof Error ? error : undefined);
  }
};

export const toBase64Url = (bytes: Uint8Array): string => {
  let out = '';
  let index = 0;
  for (; index + 2 < bytes.length; index += 3) {
    const chunk = (bytes[index]! << 16) | (bytes[index + 1]! << 8) | bytes[index + 2]!;
    out += BASE64URL[(chunk >> 18) & 63]! + BASE64URL[(chunk >> 12) & 63]! + BASE64URL[(chunk >> 6) & 63]! + BASE64URL[chunk & 63]!;
  }
  const rest = bytes.length - index;
  if (rest === 1) {
    const chunk = bytes[index]! << 16;
    out += BASE64URL[(chunk >> 18) & 63]! + BASE64URL[(chunk >> 12) & 63]!;
  } else if (rest === 2) {
    const chunk = (bytes[index]! << 16) | (bytes[index + 1]! << 8);
    out += BASE64URL[(chunk >> 18) & 63]! + BASE64URL[(chunk >> 12) & 63]! + BASE64URL[(chunk >> 6) & 63]!;
  }
  return out;
};

export const fromBase64Url = (text: string): Uint8Array => {
  if (text.length % 4 === 1) return fail('unsupported-format', 'Invalid base64url length');
  const values: number[] = [];
  for (const char of text) {
    const value = BASE64URL_INDEX.get(char);
    if (value === undefined) return fail('unsupported-format', 'Invalid base64url character');
    values.push(value);
  }
  const out = new Uint8Array(Math.floor((values.length * 6) / 8));
  let bits = 0;
  let buffer = 0;
  let offset = 0;
  for (const value of values) {
    buffer = (buffer << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[offset++] = (buffer >> bits) & 0xff;
    }
  }
  if (bits > 0 && (buffer & ((1 << bits) - 1)) !== 0) return fail('unsupported-format', 'Non-canonical base64url');
  return out;
};

export const fromBase64UrlOfLength = (text: string, length: number): Uint8Array => {
  const bytes = fromBase64Url(text);
  if (bytes.length !== length) return fail('unsupported-format', `Expected ${length} bytes`);
  return bytes;
};

export const concat = (...parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
};

export const uint16 = (value: number): Uint8Array => {
  if (!Number.isInteger(value) || value < 0 || value > 0xffff) return fail('invalid-input', 'uint16 out of range');
  return new Uint8Array([value >>> 8, value & 0xff]);
};

export const uint32 = (value: number): Uint8Array => {
  if (!Number.isInteger(value) || value < 0 || value > 0xffffffff) return fail('invalid-input', 'uint32 out of range');
  return new Uint8Array([value >>> 24, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff]);
};

export const readUint16 = (bytes: Uint8Array, offset: number): number => {
  if (offset + 2 > bytes.length) return fail('unsupported-format', 'Truncated uint16');
  return (bytes[offset]! << 8) | bytes[offset + 1]!;
};

export const readUint32 = (bytes: Uint8Array, offset: number): number => {
  if (offset + 4 > bytes.length) return fail('unsupported-format', 'Truncated uint32');
  return ((bytes[offset]! << 24) >>> 0) + (bytes[offset + 1]! << 16) + (bytes[offset + 2]! << 8) + bytes[offset + 3]!;
};

export type AadField = string | Uint8Array;

const fieldBytes = (field: AadField): Uint8Array => (field instanceof Uint8Array ? field : utf8(field));

export const aad = (label: string, ...fields: AadField[]): Uint8Array => {
  const parts: Uint8Array[] = [];
  for (const field of [label, ...fields]) {
    const bytes = fieldBytes(field);
    parts.push(uint16(bytes.length), bytes);
  }
  return concat(...parts);
};

export const bytesEqual = (left: Uint8Array, right: Uint8Array): boolean => {
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let index = 0; index < left.length; index++) diff |= left[index]! ^ right[index]!;
  return diff === 0;
};

export const randomBytes = (length: number): Uint8Array => crypto.getRandomValues(new Uint8Array(length));

export const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const CROCKFORD_INDEX = new Map([...CROCKFORD].map((char, index) => [char, index]));

export const normalizeCrockford = (input: string, length: number): string => {
  const normalized = input
    .replace(/[\s-]/g, '')
    .toUpperCase()
    .replace(/[IL]/g, '1')
    .replace(/O/g, '0');
  if (normalized.length !== length || [...normalized].some((char) => !CROCKFORD_INDEX.has(char))) {
    return fail('bad-code', 'Not a valid code');
  }
  return normalized;
};

export const crockfordFromBits = (bytes: Uint8Array, bitCount: number): string => {
  if (bitCount % 5 !== 0 || bitCount > bytes.length * 8) return fail('invalid-input', 'Bit count does not fit');
  let out = '';
  for (let bit = 0; bit < bitCount; bit += 5) {
    let value = 0;
    for (let index = 0; index < 5; index++) {
      const position = bit + index;
      value = (value << 1) | ((bytes[position >> 3]! >> (7 - (position & 7))) & 1);
    }
    out += CROCKFORD[value]!;
  }
  return out;
};

export const bitsFromCrockford = (text: string): Uint8Array => {
  const out = new Uint8Array(Math.ceil((text.length * 5) / 8));
  let position = 0;
  for (const char of text) {
    const value = CROCKFORD_INDEX.get(char);
    if (value === undefined) return fail('bad-code', 'Not a Crockford character');
    for (let index = 4; index >= 0; index--) {
      if ((value >> index) & 1) out[position >> 3] = (out[position >> 3] ?? 0) | (1 << (7 - (position & 7)));
      position++;
    }
  }
  return out;
};

export const groupCode = (code: string, size = 4): string => code.match(new RegExp(`.{1,${size}}`, 'g'))?.join('-') ?? '';
