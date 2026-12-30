const PNG_CHUNKS = new Set(['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'cHRM', 'gAMA', 'iCCP', 'sBIT', 'sRGB', 'cICP', 'mDCV', 'cLLI', 'bKGD', 'pHYs', 'acTL', 'fcTL', 'fdAT']);
const WEBP_CHUNKS = new Set(['VP8X', 'ICCP', 'ANIM', 'ANMF', 'ALPH', 'VP8 ', 'VP8L']);
const EXIF_HEADER = 'Exif\0\0';
const MAX_PARTS = 65536;

function keep(parts: Uint8Array[], part: Uint8Array): void {
  if (parts.length >= MAX_PARTS) throw new Error('Too many picture parts');
  parts.push(part);
}

const viewOf = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
const text = (bytes: Uint8Array, start: number, length: number) => String.fromCharCode(...bytes.subarray(start, start + length));
const ascii = (value: string) => Uint8Array.from(value, (char) => char.charCodeAt(0));

function concat(parts: readonly Uint8Array[]): Uint8Array {
  const result = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
}

function orientationOf(tiff: Uint8Array): number {
  const order = text(tiff, 0, 2);
  if (tiff.length < 14 || (order !== 'II' && order !== 'MM')) return 0;
  const little = order === 'II';
  const view = viewOf(tiff);
  const directory = view.getUint32(4, little);
  if (directory + 2 > tiff.length) return 0;
  const count = view.getUint16(directory, little);
  for (let index = 0; index < count; index++) {
    const entry = directory + 2 + index * 12;
    if (entry + 12 > tiff.length) return 0;
    if (view.getUint16(entry, little) !== 0x0112) continue;
    const value = view.getUint16(entry + 8, little);
    return value >= 2 && value <= 8 ? value : 0;
  }
  return 0;
}

const orientationTiff = (value: number) => Uint8Array.from([
  0x4d, 0x4d, 0, 0x2a, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, value, 0, 0, 0, 0, 0, 0,
]);

function stripJpeg(bytes: Uint8Array): Uint8Array[] {
  const view = viewOf(bytes);
  const kept: Uint8Array[] = [];
  let orientation = 0;
  let scanned = false;
  let at = 2;
  for (;;) {
    if (bytes[at] !== 0xff) throw new Error('Unreadable JPEG');
    while (bytes[at + 1] === 0xff) at++;
    const marker = bytes[at + 1];
    if (marker === undefined) throw new Error('Unreadable JPEG');
    if (marker === 0xd9) {
      if (!scanned) throw new Error('Unreadable JPEG');
      break;
    }
    if (at + 4 > bytes.length) throw new Error('Unreadable JPEG');
    const length = view.getUint16(at + 2);
    let end = at + 2 + length;
    if (length < 2 || end > bytes.length) throw new Error('Unreadable JPEG');
    const data = at + 4;
    if (marker === 0xda) {
      scanned = true;
      for (;;) {
        end = bytes.indexOf(0xff, end);
        if (end < 0) {
          end = bytes.length;
          break;
        }
        const next = bytes[end + 1];
        if (next === undefined) break;
        if (next === 0 || (next >= 0xd0 && next <= 0xd7)) end += 2;
        else if (next === 0xff) end++;
        else break;
      }
      keep(kept, bytes.subarray(at, end));
      if (end + 1 >= bytes.length) break;
    } else if (marker === 0xe0) {
      if (length >= 16 && text(bytes, data, 5) === 'JFIF\0') {
        keep(kept, length === 16 && !bytes[at + 16] && !bytes[at + 17]
          ? bytes.subarray(at, end)
          : concat([Uint8Array.from([0xff, 0xe0, 0, 16]), bytes.subarray(data, data + 12), new Uint8Array(2)]));
      }
    } else if (marker === 0xe1) {
      if (!orientation && text(bytes, data, 6) === EXIF_HEADER) orientation = orientationOf(bytes.subarray(data + 6, end));
    } else if (marker === 0xe2) {
      if (text(bytes, data, 12) === 'ICC_PROFILE\0') keep(kept, bytes.subarray(at, end));
    } else if (marker === 0xee) {
      if (length === 14 && text(bytes, data, 5) === 'Adobe') keep(kept, bytes.subarray(at, end));
    } else if (marker !== 0xfe && (marker < 0xe0 || marker > 0xef)) {
      keep(kept, bytes.subarray(at, end));
    }
    at = end;
  }
  const exif = orientation ? [Uint8Array.from([0xff, 0xe1, 0, 34]), ascii(EXIF_HEADER), orientationTiff(orientation)] : [];
  return [bytes.subarray(0, 2), ...exif, ...kept, Uint8Array.from([0xff, 0xd9])];
}

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const body = concat([ascii(type), data]);
  const chunk = new Uint8Array(body.length + 8);
  const view = viewOf(chunk);
  view.setUint32(0, data.length);
  chunk.set(body, 4);
  view.setUint32(body.length + 4, crc32(body));
  return chunk;
}

function stripPng(bytes: Uint8Array): Uint8Array[] {
  const view = viewOf(bytes);
  const kept: Uint8Array[] = [];
  let orientation = 0;
  let at = 8;
  for (let type = ''; type !== 'IEND';) {
    if (at + 12 > bytes.length) throw new Error('Unreadable PNG');
    const end = at + 12 + view.getUint32(at);
    if (end > bytes.length) throw new Error('Unreadable PNG');
    type = text(bytes, at + 4, 4);
    if (!kept.length && type !== 'IHDR') throw new Error('Unreadable PNG');
    if (PNG_CHUNKS.has(type)) keep(kept, bytes.subarray(at, end));
    else if (type === 'eXIf' && !orientation) orientation = orientationOf(bytes.subarray(at + 8, end - 4));
    at = end;
  }
  if (orientation) kept.splice(1, 0, pngChunk('eXIf', orientationTiff(orientation)));
  return [bytes.subarray(0, 8), ...kept];
}

function webpChunk(type: string, data: Uint8Array): Uint8Array {
  const chunk = new Uint8Array(8 + data.length + (data.length & 1));
  chunk.set(ascii(type));
  viewOf(chunk).setUint32(4, data.length, true);
  chunk.set(data, 8);
  return chunk;
}

function stripWebp(bytes: Uint8Array): Uint8Array[] {
  const view = viewOf(bytes);
  const limit = 8 + view.getUint32(4, true);
  if (limit > bytes.length) throw new Error('Unreadable WebP');
  const kept: Uint8Array[] = [];
  let orientation = 0;
  let extended = false;
  for (let at = 12; at < limit;) {
    if (at + 8 > limit) throw new Error('Unreadable WebP');
    const size = view.getUint32(at + 4, true);
    const data = at + 8;
    const end = data + size + (size & 1);
    if (data + size > limit) throw new Error('Unreadable WebP');
    const type = text(bytes, at, 4);
    if (type === 'EXIF' && !orientation) {
      const start = text(bytes, data, 6) === EXIF_HEADER ? data + 6 : data;
      orientation = orientationOf(bytes.subarray(start, data + size));
    } else if (WEBP_CHUNKS.has(type)) {
      if (type === 'VP8X') extended = true;
      keep(kept, end > limit ? webpChunk(type, bytes.subarray(data, data + size)) : bytes.subarray(at, end));
    }
    at = end;
  }
  if (!extended) orientation = 0;
  const chunks = kept.map((chunk) => {
    if (text(chunk, 0, 4) !== 'VP8X' || chunk.length < 9) return chunk;
    const header = chunk.slice();
    header[8] = ((chunk[8] ?? 0) & ~0x0c) | (orientation ? 0x08 : 0);
    return header;
  });
  if (orientation) chunks.push(webpChunk('EXIF', orientationTiff(orientation)));
  const header = bytes.slice(0, 12);
  viewOf(header).setUint32(4, 4 + chunks.reduce((sum, chunk) => sum + chunk.length, 0), true);
  return [header, ...chunks];
}

function sameBytes(bytes: Uint8Array, parts: readonly Uint8Array[]): boolean {
  let offset = 0;
  for (const part of parts) {
    if (part.buffer !== bytes.buffer || part.byteOffset !== bytes.byteOffset + offset) {
      if (offset + part.length > bytes.length) return false;
      for (let index = 0; index < part.length; index++) if (part[index] !== bytes[offset + index]) return false;
    }
    offset += part.length;
  }
  return offset === bytes.length;
}

export function stripImageMetadata(bytes: Uint8Array): Uint8Array {
  let parts: Uint8Array[];
  if (text(bytes, 0, 8) === '\x89PNG\r\n\x1a\n') parts = stripPng(bytes);
  else if (text(bytes, 0, 3) === '\xff\xd8\xff') parts = stripJpeg(bytes);
  else if (bytes.length >= 12 && text(bytes, 0, 4) === 'RIFF' && text(bytes, 8, 4) === 'WEBP') parts = stripWebp(bytes);
  else throw new Error('Unknown picture type');
  return sameBytes(bytes, parts) ? bytes : concat(parts);
}
