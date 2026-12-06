import { z } from 'zod';

import type { InboundDelivery } from './providers.js';


const subtle = globalThis.crypto.subtle;
const INFO = new TextEncoder().encode('openchamber-hook-v1');
const KEY_BYTES = 65;
const IV_BYTES = 12;

const headSchema = z.object({ v: z.literal(1), receivedAt: z.number(), headers: z.record(z.string(), z.string()) });

export const openSealedEvent = async (blob: Buffer, aad: string, hostPrivateKey: CryptoKey): Promise<InboundDelivery> => {
  if (blob[0] !== 1 || blob.length < 1 + KEY_BYTES + IV_BYTES + 16) throw new Error('The relay sent an event this version cannot read');
  const ephemeralRaw = new Uint8Array(blob.subarray(1, 1 + KEY_BYTES));
  const iv = new Uint8Array(blob.subarray(1 + KEY_BYTES, 1 + KEY_BYTES + IV_BYTES));
  const sealed = new Uint8Array(blob.subarray(1 + KEY_BYTES + IV_BYTES));
  const ephemeral = await subtle.importKey('raw', ephemeralRaw, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = await subtle.deriveBits({ name: 'ECDH', public: ephemeral }, hostPrivateKey, 256);
  const ikm = await subtle.importKey('raw', shared, 'HKDF', false, ['deriveKey']);
  const key = await subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: ephemeralRaw, info: INFO }, ikm, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  const plain = Buffer.from(await subtle.decrypt({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(aad) }, key, sealed));
  const headLength = plain.readUInt32BE(0);
  const head = headSchema.parse(JSON.parse(plain.subarray(4, 4 + headLength).toString('utf8')));
  return { receivedAt: head.receivedAt, headers: head.headers, body: plain.subarray(4 + headLength) };
};
