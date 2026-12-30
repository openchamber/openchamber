import { describe, expect, it } from 'vitest';

import { stripImageMetadata } from './image-metadata.js';

const latin = (value) => Buffer.from(value, 'latin1');
const secret = 'GPS 50.45N';
// A little-endian TIFF block turned on its side, with a private string after the directory.
const tiff = Buffer.concat([latin('II*\0'), Buffer.from([8, 0, 0, 0, 1, 0, 0x12, 1, 3, 0, 1, 0, 0, 0, 6, 0, 0, 0, 0, 0, 0, 0]), latin(secret)]);
const segment = (marker, data) => Buffer.concat([Buffer.from([0xff, marker, (data.length + 2) >> 8, (data.length + 2) & 255]), data]);
const pngChunk = (type, data) => {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  return Buffer.concat([length, latin(type), data, Buffer.alloc(4)]);
};
const webpChunk = (type, data) => {
  const length = Buffer.alloc(4);
  length.writeUInt32LE(data.length);
  return Buffer.concat([latin(type), length, data, Buffer.alloc(data.length & 1)]);
};
const webp = (...chunks) => {
  const body = Buffer.concat([latin('WEBP'), ...chunks]);
  const length = Buffer.alloc(4);
  length.writeUInt32LE(body.length);
  return Buffer.concat([latin('RIFF'), length, body]);
};

const ICC = segment(0xe2, latin('ICC_PROFILE\0\x01\x01colour'));
// Two scans with a stuffed byte and a restart marker, as a progressive photo has.
const SCANS = Buffer.concat([segment(0xda, latin('a')), Buffer.from([1, 0xff, 0, 2, 0xff, 0xd0, 3]), segment(0xc4, latin('table')), segment(0xda, latin('b')), Buffer.from([4, 5])]);
const END = Buffer.from([0xff, 0xd9]);
const SOI = Buffer.from([0xff, 0xd8]);
const PIXELS = pngChunk('IDAT', latin('pixels'));

const pictures = {
  jpeg: {
    bytes: Buffer.concat([
      SOI, segment(0xe1, Buffer.concat([latin('Exif\0\0'), tiff])), segment(0xe1, latin(`http://ns.adobe.com/xap/1.0/\0${secret}`)),
      ICC, segment(0xe2, latin(`MPF\0${secret}`)), segment(0xed, latin(secret)), segment(0xfe, latin(secret)), SCANS, END, latin(secret),
    ]),
    kept: [ICC, SCANS],
  },
  png: {
    bytes: Buffer.concat([
      latin('\x89PNG\r\n\x1a\n'), pngChunk('IHDR', Buffer.alloc(13)), pngChunk('eXIf', tiff), pngChunk('tEXt', latin(secret)),
      pngChunk('iTXt', latin(secret)), PIXELS, pngChunk('IEND', Buffer.alloc(0)), latin(secret),
    ]),
    kept: [PIXELS],
  },
  webp: {
    bytes: webp(webpChunk('VP8X', Buffer.from([0x2c, 0, 0, 0, 0, 0, 0, 0, 0, 0])), webpChunk('ICCP', latin('colour')), webpChunk('VP8L', latin('pixels!')), webpChunk('EXIF', tiff), webpChunk('XMP ', latin(secret))),
    kept: [webpChunk('ICCP', latin('colour')), webpChunk('VP8L', latin('pixels!'))],
  },
};

describe('stripImageMetadata', () => {
  for (const [name, { bytes, kept }] of Object.entries(pictures)) {
    it(`removes hidden data from a ${name} and keeps its pixels, colours and orientation`, () => {
      const clean = Buffer.from(stripImageMetadata(bytes));
      expect(clean.includes('GPS')).toBe(false);
      for (const part of kept) expect(clean.includes(part)).toBe(true);
      expect(clean.includes(Buffer.from([0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6]))).toBe(true);
      expect(stripImageMetadata(clean)).toBe(clean);
    });
  }

  it('refuses a picture split into an absurd number of chunks', () => {
    const empty = pngChunk('IDAT', Buffer.alloc(0));
    const bytes = Buffer.concat([latin('\x89PNG\r\n\x1a\n'), pngChunk('IHDR', Buffer.alloc(13)), ...Array(70000).fill(empty), pngChunk('IEND', Buffer.alloc(0))]);
    expect(() => stripImageMetadata(bytes)).toThrow('Too many picture parts');
  });

  it('refuses a picture it cannot read to the end instead of passing it through', () => {
    for (const bytes of [pictures.png.bytes.subarray(0, 60), pictures.webp.bytes.subarray(0, 60), pictures.jpeg.bytes.subarray(0, 20), latin('GIF89a'), Buffer.concat([SOI, END])]) {
      expect(() => stripImageMetadata(bytes)).toThrow();
    }
  });
});
