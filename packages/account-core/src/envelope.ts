import { z } from 'zod';

import { aad, concat, randomBytes, readUint32, toBase64Url, uint32 } from './bytes.ts';
import { fail } from './errors.ts';
import { isDeviceId } from './ids.ts';
import { jsonObjectSchema, encodeCanonicalJson, parseCanonicalJson, positiveUint32Schema, sequenceSchema, timestampSchema } from './json.ts';
import { aesGcmDecrypt, aesGcmEncrypt, LABEL, sha256 } from './kdf.ts';

export const ENVELOPE_FORMAT = 0x01;
export const FLAG_COMPRESSED = 0x01;
export const FLAG_PADDED = 0x02;
export const ENVELOPE_HEADER_BYTES = 18;
export const MAX_FRAME_BYTES = 8 * 1024 * 1024;
export const MAX_OBJECT_HEADER_BYTES = 4096;
export const PAD_BLOCK = 256;

export const objectHeaderSchema = z.strictObject({
  k: z.string().min(1).max(1024),
  s: positiveUint32Schema,
  q: sequenceSchema,
  t: timestampSchema,
  d: z.string().refine(isDeviceId, 'Invalid device id'),
  del: z.boolean(),
  ct: z.string().min(1).max(128),
  m: jsonObjectSchema,
});
export type ObjectHeader = z.infer<typeof objectHeaderSchema>;

export interface Compression {
  gzip(bytes: Uint8Array): Promise<Uint8Array>;
  gunzip(bytes: Uint8Array, limit: number): Promise<Uint8Array>;
}

export type ObjectAddress = { keyspace: string; incarnation: string; namespace: string; oid: string };
export type CompressMode = 'never' | 'auto' | 'always';

export type SealObjectInput = {
  key: CryptoKey;
  generation: number;
  address: ObjectAddress;
  header: ObjectHeader;
  body: Uint8Array;
  compress: CompressMode;
  pad: boolean;
  compression?: Compression | undefined;
  nonce?: Uint8Array | undefined;
};

export type OpenedObject = { header: ObjectHeader; body: Uint8Array; flags: number; generation: number };

export type EnvelopeInfo = { flags: number; generation: number };

const objectAad = (fixedHeader: Uint8Array, address: ObjectAddress): Uint8Array =>
  aad(`${LABEL} object`, fixedHeader, address.keyspace, address.incarnation, address.namespace, address.oid);

export const readEnvelopeInfo = (envelope: Uint8Array): EnvelopeInfo => {
  if (envelope.length < ENVELOPE_HEADER_BYTES + 16) return fail('unsupported-format', 'Envelope too short');
  if (envelope[0] !== ENVELOPE_FORMAT) return fail('unsupported-format', 'Unknown envelope format');
  const flags = envelope[1]!;
  if ((flags & ~(FLAG_COMPRESSED | FLAG_PADDED)) !== 0) return fail('unsupported-format', 'Unknown envelope flags');
  const generation = readUint32(envelope, 2);
  if (generation < 1) return fail('unsupported-format', 'Generation 0');
  return { flags, generation };
};

const padFrame = (frame: Uint8Array): Uint8Array => {
  const total = Math.ceil((4 + frame.length) / PAD_BLOCK) * PAD_BLOCK;
  const out = new Uint8Array(total);
  out.set(uint32(frame.length), 0);
  out.set(frame, 4);
  return out;
};

const unpadFrame = (frame: Uint8Array): Uint8Array => {
  const length = readUint32(frame, 0);
  if (4 + length > frame.length) return fail('unsupported-format', 'Padded length does not fit');
  if (frame.length !== Math.ceil((4 + length) / PAD_BLOCK) * PAD_BLOCK) return fail('unsupported-format', 'Wrong padded size');
  for (let index = 4 + length; index < frame.length; index++) {
    if (frame[index] !== 0) return fail('unsupported-format', 'Non-zero padding');
  }
  return frame.subarray(4, 4 + length);
};

export const sealObject = async (input: SealObjectInput): Promise<Uint8Array> => {
  const { header, body } = input;
  if (header.del && body.length > 0) return fail('invalid-input', 'A delete has an empty body');
  const headerBytes = encodeCanonicalJson(objectHeaderSchema, header);
  if (headerBytes.length > MAX_OBJECT_HEADER_BYTES) return fail('invalid-input', 'Object header too large');
  const frame0 = concat(uint32(headerBytes.length), headerBytes, body);
  if (frame0.length > MAX_FRAME_BYTES) return fail('too-large', 'Object too large');
  let flags = 0;
  let frame = frame0;
  if (input.compress !== 'never') {
    if (!input.compression) return fail('invalid-input', 'Compression requested without an implementation');
    const compressed = await input.compression.gzip(frame0);
    if (input.compress === 'always' || compressed.length * 10 <= frame0.length * 9) {
      frame = compressed;
      flags |= FLAG_COMPRESSED;
    }
  }
  if (input.pad) {
    frame = padFrame(frame);
    flags |= FLAG_PADDED;
  }
  const nonce = input.nonce ?? randomBytes(12);
  const fixedHeader = concat(new Uint8Array([ENVELOPE_FORMAT, flags]), uint32(input.generation), nonce);
  const ciphertext = await aesGcmEncrypt(input.key, nonce, frame, objectAad(fixedHeader.subarray(0, 6), input.address));
  return concat(fixedHeader, ciphertext);
};

export type OpenObjectInput = {
  envelope: Uint8Array;
  address: ObjectAddress;
  keyFor: (generation: number) => Promise<CryptoKey>;
  compression?: Compression | undefined;
};

export const openObject = async (input: OpenObjectInput): Promise<OpenedObject> => {
  const { envelope } = input;
  const { flags, generation } = readEnvelopeInfo(envelope);
  const key = await input.keyFor(generation);
  const nonce = envelope.subarray(6, ENVELOPE_HEADER_BYTES);
  let frame = await aesGcmDecrypt(key, nonce, envelope.subarray(ENVELOPE_HEADER_BYTES), objectAad(envelope.subarray(0, 6), input.address));
  if (flags & FLAG_PADDED) frame = unpadFrame(frame);
  if (flags & FLAG_COMPRESSED) {
    if (!input.compression) return fail('unsupported-format', 'Compressed object without an implementation');
    try {
      frame = await input.compression.gunzip(frame, MAX_FRAME_BYTES);
    } catch (error) {
      return fail('unsupported-format', 'Compressed frame does not inflate', error instanceof Error ? error : undefined);
    }
  }
  if (frame.length > MAX_FRAME_BYTES) return fail('too-large', 'Frame too large');
  const headerLength = readUint32(frame, 0);
  if (headerLength > MAX_OBJECT_HEADER_BYTES || 4 + headerLength > frame.length) return fail('unsupported-format', 'Bad object header length');
  const header = parseCanonicalJson(frame.subarray(4, 4 + headerLength), objectHeaderSchema);
  const body = frame.slice(4 + headerLength);
  if (header.del && body.length > 0) return fail('unsupported-format', 'A delete carries a body');
  return { header, body, flags, generation };
};

export const envelopeDigest = async (envelope: Uint8Array): Promise<string> => toBase64Url(await sha256(envelope));
