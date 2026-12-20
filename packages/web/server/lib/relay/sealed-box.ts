import { generateEcdhKeyPair } from './e2ee.js';

const subtle = globalThis.crypto.subtle;
const VERSION = 1;
const KEY_BYTES = 65;
const IV_BYTES = 12;
const HEADER_BYTES = 1 + KEY_BYTES + IV_BYTES;
const encoder = new TextEncoder();

const deriveKey = async (privateKey: CryptoKey, publicKey: CryptoKey, ephemeral: Uint8Array<ArrayBuffer>, info: string, use: 'encrypt' | 'decrypt') => {
  const shared = await subtle.deriveBits({ name: 'ECDH', public: publicKey }, privateKey, 256);
  const ikm = await subtle.importKey('raw', shared, 'HKDF', false, ['deriveKey']);
  return subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: ephemeral, info: encoder.encode(info) },
    ikm, { name: 'AES-GCM', length: 256 }, false, [use],
  );
};

export const sealToHost = async (plaintext: Uint8Array<ArrayBuffer>, publicKey: CryptoKey, info: string, aad: string) => {
  const ephemeral = await generateEcdhKeyPair();
  const raw = new Uint8Array(await subtle.exportKey('raw', ephemeral.publicKey));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const key = await deriveKey(ephemeral.privateKey, publicKey, raw, info, 'encrypt');
  const ciphertext = await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: encoder.encode(aad) }, key, plaintext);
  return Buffer.concat([Buffer.from([VERSION]), raw, iv, Buffer.from(ciphertext)]);
};

export const openHostSeal = async (blob: Buffer, privateKey: CryptoKey, info: string, aad: string) => {
  if (blob[0] !== VERSION || blob.length < HEADER_BYTES + 16) throw new Error('Invalid sealed envelope');
  const raw = new Uint8Array(blob.subarray(1, 1 + KEY_BYTES));
  const iv = new Uint8Array(blob.subarray(1 + KEY_BYTES, HEADER_BYTES));
  const ciphertext = new Uint8Array(blob.subarray(HEADER_BYTES));
  const ephemeral = await subtle.importKey('raw', raw, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const key = await deriveKey(privateKey, ephemeral, raw, info, 'decrypt');
  return Buffer.from(await subtle.decrypt({ name: 'AES-GCM', iv, additionalData: encoder.encode(aad) }, key, ciphertext));
};
