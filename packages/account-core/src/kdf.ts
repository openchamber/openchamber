import { concat, uint32, utf8 } from './bytes.ts';
import { fail } from './errors.ts';
import { assertIncarnation, assertKeyspaceId, assertNamespace } from './ids.ts';

export const LABEL = 'openchamber-account-v1';

export const owned = (bytes: Uint8Array): Uint8Array<ArrayBuffer> => new Uint8Array(bytes);

export const sha256 = async (bytes: Uint8Array): Promise<Uint8Array> =>
  new Uint8Array(await crypto.subtle.digest('SHA-256', owned(bytes)));

export const contextSalt = (keyspace: string, incarnation: string): Uint8Array =>
  concat(utf8(assertKeyspaceId(keyspace)), new Uint8Array([0]), utf8(assertIncarnation(incarnation)));

const hkdfMaterial = (ikm: Uint8Array) =>
  crypto.subtle.importKey('raw', owned(ikm), 'HKDF', false, ['deriveBits', 'deriveKey']);

const hkdfParams = (salt: Uint8Array, info: string): HkdfParams => ({
  name: 'HKDF', hash: 'SHA-256', salt: owned(salt), info: owned(utf8(info)),
});

export const hkdfBytes = async (ikm: Uint8Array, salt: Uint8Array, info: string): Promise<Uint8Array> =>
  new Uint8Array(await crypto.subtle.deriveBits(hkdfParams(salt, info), await hkdfMaterial(ikm), 256));

export const hkdfAesKey = async (ikm: Uint8Array, salt: Uint8Array, info: string): Promise<CryptoKey> =>
  crypto.subtle.deriveKey(hkdfParams(salt, info), await hkdfMaterial(ikm), { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);

export const hkdfHmacKey = async (ikm: Uint8Array, salt: Uint8Array, info: string): Promise<CryptoKey> =>
  crypto.subtle.deriveKey(hkdfParams(salt, info), await hkdfMaterial(ikm), { name: 'HMAC', hash: 'SHA-256', length: 256 }, false, ['sign', 'verify']);

export const hmacSha256 = async (key: CryptoKey, data: Uint8Array): Promise<Uint8Array> =>
  new Uint8Array(await crypto.subtle.sign('HMAC', key, owned(data)));

export const importAesKey = (raw: Uint8Array): Promise<CryptoKey> => {
  if (raw.length !== 32) return Promise.reject(fail('invalid-input', 'AES key must be 32 bytes'));
  return crypto.subtle.importKey('raw', owned(raw), { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
};

export const aesGcmEncrypt = async (key: CryptoKey, nonce: Uint8Array, plaintext: Uint8Array, additionalData: Uint8Array): Promise<Uint8Array> => {
  if (nonce.length !== 12) return fail('invalid-input', 'Nonce must be 12 bytes');
  return new Uint8Array(await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: owned(nonce), additionalData: owned(additionalData), tagLength: 128 }, key, owned(plaintext),
  ));
};

export const aesGcmDecrypt = async (key: CryptoKey, nonce: Uint8Array, ciphertext: Uint8Array, additionalData: Uint8Array): Promise<Uint8Array> => {
  if (ciphertext.length < 16) return fail('unsupported-format', 'Ciphertext shorter than its tag');
  try {
    return new Uint8Array(await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: owned(nonce), additionalData: owned(additionalData), tagLength: 128 }, key, owned(ciphertext),
    ));
  } catch (error) {
    return fail('bad-ciphertext', 'Decryption failed', error instanceof Error ? error : undefined);
  }
};

export const assertSecretKey = (key: Uint8Array): Uint8Array =>
  key.length === 32 ? key : fail('invalid-input', 'Secret keys are 32 bytes');

export const namespaceDataKey = (adk: Uint8Array, keyspace: string, incarnation: string, namespace: string): Promise<CryptoKey> =>
  hkdfAesKey(assertSecretKey(adk), contextSalt(keyspace, incarnation), `${LABEL} data ${assertNamespace(namespace)}`);

export const keyringKey = (adk: Uint8Array, keyspace: string, incarnation: string): Promise<CryptoKey> =>
  hkdfAesKey(assertSecretKey(adk), contextSalt(keyspace, incarnation), `${LABEL} keyring`);

export const keyCommit = async (adk: Uint8Array, keyspace: string, incarnation: string, generation: number): Promise<Uint8Array> =>
  hmacSha256(await hkdfHmacKey(assertSecretKey(adk), contextSalt(keyspace, incarnation), `${LABEL} key commit`), uint32(generation));

export const objectIdKey = (idKey: Uint8Array, keyspace: string, incarnation: string, namespace: string): Promise<CryptoKey> =>
  hkdfHmacKey(assertSecretKey(idKey), contextSalt(keyspace, incarnation), `${LABEL} id ${assertNamespace(namespace)}`);
