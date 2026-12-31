import { randomInt } from 'node:crypto';
import type { JsonValue } from './contracts.js';

const { subtle } = crypto;
const encoder = new TextEncoder();
export const DOCUMENT_AAD = 'openchamber-share-v1 document';
export const ANSWER_AAD = 'openchamber-share-v1 answer';
export const SEAL_OVERHEAD_BYTES = 29;
export const generateLinkKey = () => crypto.getRandomValues(new Uint8Array(32));
export const generatePin = () => String(randomInt(1000000)).padStart(6, '0');
export const toBase64Url = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64url');
export const fromBase64Url = (text: string) => Uint8Array.from(Buffer.from(text, 'base64url'));
export const importEncKey = (raw: Uint8Array<ArrayBuffer>) =>
  subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);

export async function deriveShareSecrets(linkKey: Uint8Array<ArrayBuffer>, pin: string) {
  const material = await subtle.importKey('raw', linkKey, 'HKDF', false, ['deriveBits']);
  const salt = encoder.encode(pin);
  const derive = async (label: string) => new Uint8Array(await subtle.deriveBits({
    name: 'HKDF', hash: 'SHA-256', salt, info: encoder.encode(`openchamber-share-v1 ${label}`),
  }, material, 256));
  return { auth: await derive('auth'), enc: await derive('enc') };
}

export async function deriveShareKeys(linkKey: Uint8Array<ArrayBuffer>, pin: string) {
  const { auth, enc } = await deriveShareSecrets(linkKey, pin);
  try {
    const encKey = await importEncKey(enc);
    return { auth, encKey, authHash: toBase64Url(new Uint8Array(await subtle.digest('SHA-256', auth))) };
  } finally {
    enc.fill(0);
  }
}

export async function sealJson(key: CryptoKey, value: JsonValue, aad: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const bytes = await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: encoder.encode(aad) },
    key, encoder.encode(JSON.stringify(value)));
  const result = new Uint8Array(13 + bytes.byteLength);
  result[0] = 1;
  result.set(iv, 1);
  result.set(new Uint8Array(bytes), 13);
  return result;
}

export async function openJson(key: CryptoKey, blob: Uint8Array<ArrayBuffer>, aad: string): Promise<JsonValue> {
  if (blob[0] !== 1 || blob.length < SEAL_OVERHEAD_BYTES) throw new Error('Unknown share blob format');
  const plain = await subtle.decrypt({ name: 'AES-GCM', iv: blob.slice(1, 13), additionalData: encoder.encode(aad) },
    key, blob.slice(13));
  return JSON.parse(new TextDecoder().decode(plain));
}
