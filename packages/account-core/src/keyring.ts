import { z } from 'zod';

import { aad, bytesEqual, concat, fromBase64Url, randomBytes, readUint32, toBase64Url, uint32 } from './bytes.ts';
import { fail } from './errors.ts';
import { headDigest } from './head.ts';
import { ecPrivateJwkSchema, type EcPrivateJwk } from './device-keys.ts';
import { base64UrlBytesSchema, encodeCanonicalJson, parseCanonicalJson, positiveUint32Schema } from './json.ts';
import { aesGcmDecrypt, aesGcmEncrypt, keyringKey, LABEL } from './kdf.ts';

export const KEYRING_FORMAT = 0x01;
const KEYRING_PREFIX_BYTES = 1 + 4 + 12;

const secretSchema = base64UrlBytesSchema(32);

export const keyringDocumentSchema = z.strictObject({
  v: z.literal(1),
  keyspace: z.string(),
  incarnation: z.string(),
  generation: positiveUint32Schema,
  idKey: secretSchema,
  keys: z.record(z.string().regex(/^[1-9][0-9]*$/), secretSchema),
  orgKeys: z.record(z.string().regex(/^[1-9][0-9]*$/), ecPrivateJwkSchema).optional(),
});
export type KeyringDocument = z.infer<typeof keyringDocumentSchema>;

export type Keyring = {
  keyspace: string;
  incarnation: string;
  generation: number;
  idKey: Uint8Array;
  keys: Map<number, Uint8Array>;
  orgKeys?: Map<number, EcPrivateJwk>;
};

const keyringAad = (prefix: Uint8Array, keyspace: string, incarnation: string): Uint8Array =>
  aad(`${LABEL} keyring`, prefix, keyspace, incarnation);

const checkGenerations = (generation: number, present: string[], what: string): void => {
  const expected = Array.from({ length: generation }, (_, index) => String(index + 1));
  if (present.length !== generation || expected.some((key, index) => present[index] !== key)) {
    fail('unsupported-format', `${what} must list generations 1 to ${generation} in order`);
  }
};

const byGeneration = <Value>(entries: Map<number, Value>): [string, Value][] =>
  [...entries.entries()].sort(([left], [right]) => left - right).map(([generation, value]) => [String(generation), value]);

const toDocument = (keyring: Keyring): KeyringDocument => {
  const document: KeyringDocument = {
    v: 1,
    keyspace: keyring.keyspace,
    incarnation: keyring.incarnation,
    generation: keyring.generation,
    idKey: toBase64Url(keyring.idKey),
    keys: Object.fromEntries(byGeneration(keyring.keys).map(([generation, key]) => [generation, toBase64Url(key)])),
  };
  if (keyring.orgKeys) document.orgKeys = Object.fromEntries(byGeneration(keyring.orgKeys));
  return document;
};

export const sealKeyring = async (keyring: Keyring, nonce: Uint8Array = randomBytes(12)): Promise<Uint8Array> => {
  const document = toDocument(keyring);
  checkGenerations(keyring.generation, Object.keys(document.keys), 'Keys');
  if (document.orgKeys) checkGenerations(keyring.generation, Object.keys(document.orgKeys), 'Org keys');
  const current = keyring.keys.get(keyring.generation);
  if (!current) return fail('invalid-input', 'Keyring misses its current key');
  const prefix = concat(new Uint8Array([KEYRING_FORMAT]), uint32(keyring.generation));
  const key = await keyringKey(current, keyring.keyspace, keyring.incarnation);
  const ciphertext = await aesGcmEncrypt(key, nonce, encodeCanonicalJson(keyringDocumentSchema, document), keyringAad(prefix, keyring.keyspace, keyring.incarnation));
  return concat(prefix, nonce, ciphertext);
};

export type OpenKeyringInput = {
  bytes: Uint8Array;
  currentKey: Uint8Array;
  keyspace: string;
  incarnation: string;
  generation: number;
  expectedDigest: string;
};

export const keyringGeneration = (bytes: Uint8Array): number => {
  if (bytes.length < KEYRING_PREFIX_BYTES + 16 || bytes[0] !== KEYRING_FORMAT) return fail('unsupported-format', 'Unknown keyring format');
  return readUint32(bytes, 1);
};

export const openKeyring = async (input: OpenKeyringInput): Promise<Keyring> => {
  const { bytes } = input;
  if (await headDigest(bytes) !== input.expectedDigest) return fail('payload-mismatch', 'Keyring is not the one the head commits to');
  if (keyringGeneration(bytes) !== input.generation) return fail('payload-mismatch', 'Keyring is for another generation');
  const key = await keyringKey(input.currentKey, input.keyspace, input.incarnation);
  const plaintext = await aesGcmDecrypt(key, bytes.subarray(5, KEYRING_PREFIX_BYTES), bytes.subarray(KEYRING_PREFIX_BYTES), keyringAad(bytes.subarray(0, 5), input.keyspace, input.incarnation));
  const document = parseCanonicalJson(plaintext, keyringDocumentSchema);
  if (document.keyspace !== input.keyspace || document.incarnation !== input.incarnation || document.generation !== input.generation) {
    return fail('payload-mismatch', 'Keyring is for another keyspace or generation');
  }
  checkGenerations(document.generation, Object.keys(document.keys), 'Keys');
  if (document.orgKeys) checkGenerations(document.generation, Object.keys(document.orgKeys), 'Org keys');
  const keys = new Map(Object.entries(document.keys).map(([generation, value]) => [Number(generation), fromBase64Url(value)]));
  if (!bytesEqual(keys.get(document.generation) ?? new Uint8Array(), input.currentKey)) return fail('payload-mismatch', 'Keyring disagrees with the granted key');
  const keyring: Keyring = {
    keyspace: document.keyspace,
    incarnation: document.incarnation,
    generation: document.generation,
    idKey: fromBase64Url(document.idKey),
    keys,
  };
  if (document.orgKeys) keyring.orgKeys = new Map(Object.entries(document.orgKeys).map(([generation, jwk]) => [Number(generation), jwk]));
  return keyring;
};
