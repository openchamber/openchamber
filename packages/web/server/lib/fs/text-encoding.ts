import { isUtf8 } from 'node:buffer';

export type TextEncoding = 'utf-8' | 'windows-1252' | 'unknown';

export class UnencodableCharacterError extends Error {
  readonly encoding: TextEncoding;
  readonly character: string;

  constructor(encoding: TextEncoding, character: string) {
    super(`${encoding} cannot store "${character}"`);
    this.encoding = encoding;
    this.character = character;
  }
}

export class EncodingChangedError extends Error {
  constructor() {
    super('The file changed to another text encoding since it was read');
  }
}

export class UnknownEncodingError extends Error {
  constructor() {
    super('The file is not UTF-8 and its encoding is not recognized');
  }
}

const UNDEFINED = null;

const WINDOWS_1252_BYTES_80_TO_9F: ReadonlyArray<number | null> = [
  0x20ac, UNDEFINED, 0x201a, 0x0192, 0x201e, 0x2026, 0x2020, 0x2021,
  0x02c6, 0x2030, 0x0160, 0x2039, 0x0152, UNDEFINED, 0x017d, UNDEFINED,
  UNDEFINED, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014,
  0x02dc, 0x2122, 0x0161, 0x203a, 0x0153, UNDEFINED, 0x017e, 0x0178,
];

const WINDOWS_1252_ENCODE = new Map<number, number>(
  WINDOWS_1252_BYTES_80_TO_9F.flatMap((codePoint, index) => (codePoint === null ? [] : [[codePoint, 0x80 + index] as const])),
);

const decodeWindows1252Byte = (byte: number): number | null => (
  byte >= 0x80 && byte <= 0x9f ? WINDOWS_1252_BYTES_80_TO_9F[byte - 0x80] ?? null : byte
);

const isTextControlByte = (byte: number) => byte === 0x09 || byte === 0x0a || byte === 0x0b || byte === 0x0c || byte === 0x0d || byte === 0x1a || byte === 0x1b;

const THREE_NON_ASCII_LETTERS = /(?:(?=\P{ASCII})\p{L}){3}/u;

const CENTRAL_EUROPEAN_LETTER_AS_SYMBOL = /\p{L}[£¥¯³¹¿]/u;

const decodeWindows1252 = (bytes: Uint8Array): string | null => {
  const codeUnits = new Uint16Array(bytes.length);
  let index = 0;
  for (const byte of bytes) {
    if (byte < 0x20 && !isTextControlByte(byte)) return null;
    const codePoint = decodeWindows1252Byte(byte);
    if (codePoint === null) return null;
    codeUnits[index] = codePoint;
    index += 1;
  }
  return Buffer.from(codeUnits.buffer).toString('utf16le');
};

export const detectTextEncoding = (bytes: Uint8Array): TextEncoding => {
  if (isUtf8(bytes)) return 'utf-8';
  const text = decodeWindows1252(bytes);
  if (text === null || THREE_NON_ASCII_LETTERS.test(text) || CENTRAL_EUROPEAN_LETTER_AS_SYMBOL.test(text)) return 'unknown';
  return 'windows-1252';
};

export const decodeText = (bytes: Uint8Array, encoding: TextEncoding): string => {
  if (encoding === 'windows-1252') {
    const text = decodeWindows1252(bytes);
    if (text !== null) return text;
  }
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('utf8');
};

export const decodeDetectedText = (bytes: Uint8Array): string => decodeText(bytes, detectTextEncoding(bytes));

export const encodeText = (content: string, encoding: TextEncoding): Buffer => {
  if (encoding === 'utf-8') return Buffer.from(content, 'utf8');
  if (encoding !== 'windows-1252') throw new UnknownEncodingError();
  const bytes = Buffer.alloc(content.length);
  let length = 0;
  for (const character of content) {
    const codePoint = character.codePointAt(0) ?? 0;
    const byte = codePoint < 0x80 || (codePoint >= 0xa0 && codePoint <= 0xff)
      ? codePoint
      : WINDOWS_1252_ENCODE.get(codePoint);
    if (byte === undefined) throw new UnencodableCharacterError(encoding, character);
    bytes[length] = byte;
    length += 1;
  }
  return bytes.subarray(0, length);
};

const isAscii = (bytes: Uint8Array) => bytes.every((byte) => byte < 0x80);

export const resolveWriteEncoding = (existing: Uint8Array | null, expected: TextEncoding | undefined): TextEncoding => {
  if (!existing) return expected ?? 'utf-8';
  const onDisk = detectTextEncoding(existing);
  if (!expected || expected === onDisk) return onDisk;
  if (isAscii(existing)) return expected;
  throw new EncodingChangedError();
};
