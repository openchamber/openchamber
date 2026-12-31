import { generateEcdhKeyPair } from './e2ee.js';

const { subtle } = crypto;
const utf8 = new TextEncoder();
const header = 1 + 65 + 12;

async function aesKey(secret: CryptoKey, peer: CryptoKey, salt: ArrayBuffer, info: string, operation: 'encrypt' | 'decrypt') {
  const bits = await subtle.deriveBits({ name: 'ECDH', public: peer }, secret, 256);
  const material = await subtle.importKey('raw', bits, 'HKDF', false, ['deriveKey']);
  return subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt, info: utf8.encode(info) },
    material, { name: 'AES-GCM', length: 256 }, false, [operation]);
}

export async function sealToHost(message: Uint8Array<ArrayBuffer>, peer: CryptoKey, info: string, aad: string) {
  const pair = await generateEcdhKeyPair();
  const raw = await subtle.exportKey('raw', pair.publicKey);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await aesKey(pair.privateKey, peer, raw, info, 'encrypt');
  const ciphertext = await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: utf8.encode(aad) }, key, message);
  return Buffer.concat([Buffer.of(1), Buffer.from(raw), iv, Buffer.from(ciphertext)]);
}

export async function openHostSeal(blob: Buffer, secret: CryptoKey, info: string, aad: string) {
  if (blob.length < header + 16 || blob[0] !== 1) throw new Error('Invalid sealed envelope');
  const raw = Uint8Array.from(blob.subarray(1, 66)).buffer;
  const peer = await subtle.importKey('raw', raw, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const key = await aesKey(secret, peer, raw, info, 'decrypt');
  const iv = Uint8Array.from(blob.subarray(66, header));
  return Buffer.from(await subtle.decrypt({ name: 'AES-GCM', iv, additionalData: utf8.encode(aad) },
    key, Uint8Array.from(blob.subarray(header))));
}
