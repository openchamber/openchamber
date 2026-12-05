import { z } from 'zod';

import { aad, bitsFromCrockford, concat, crockfordFromBits, groupCode, normalizeCrockford, randomBytes, utf8 } from './bytes.ts';
import { ecPrivateJwkSchema, type EcPrivateJwk } from './device-keys.ts';
import { fail } from './errors.ts';
import { assertKeyspaceId } from './ids.ts';
import { base64UrlBytesSchema, encodeCanonicalJson, parseCanonicalJson, sequenceSchema } from './json.ts';
import { aesGcmDecrypt, aesGcmEncrypt, hkdfAesKey, hkdfBytes, LABEL, sha256 } from './kdf.ts';

export const RECOVERY_KIT_PREFIX = 'OCRK1';
export const RECOVERY_SECRET_BYTES = 18;
const SECRET_CHARS = 28;
const CHECK_CHARS = 4;
const RECOVERY_BOX_FORMAT = 0x01;

export const generateRecoverySecret = (): Uint8Array => {
  const secret = randomBytes(RECOVERY_SECRET_BYTES);
  secret[RECOVERY_SECRET_BYTES - 1] = (secret[RECOVERY_SECRET_BYTES - 1] ?? 0) & 0xf0;
  return secret;
};

const assertSecret = (secret: Uint8Array): Uint8Array => {
  if (secret.length !== RECOVERY_SECRET_BYTES || ((secret[RECOVERY_SECRET_BYTES - 1] ?? 0) & 0x0f) !== 0) {
    return fail('invalid-input', 'Recovery secret is 140 bits');
  }
  return secret;
};

const checkChars = async (secretChars: string): Promise<string> =>
  crockfordFromBits(await sha256(concat(utf8(`${LABEL} kit check`), utf8(secretChars))), CHECK_CHARS * 5);

export const formatRecoveryKit = async (secret: Uint8Array): Promise<string> => {
  const secretChars = crockfordFromBits(assertSecret(secret), SECRET_CHARS * 5);
  return `${RECOVERY_KIT_PREFIX}-${groupCode(secretChars + await checkChars(secretChars))}`;
};

export const parseRecoveryKit = async (input: string): Promise<Uint8Array> => {
  const compact = input.replace(/[\s-]/g, '').toUpperCase().replace(/[IL]/g, '1').replace(/O/g, '0');
  const body = compact.length === RECOVERY_KIT_PREFIX.length + SECRET_CHARS + CHECK_CHARS && compact.startsWith('0CRK1')
    ? compact.slice(RECOVERY_KIT_PREFIX.length)
    : compact;
  const normalized = normalizeCrockford(body, SECRET_CHARS + CHECK_CHARS);
  const secretChars = normalized.slice(0, SECRET_CHARS);
  if (normalized.slice(SECRET_CHARS) !== await checkChars(secretChars)) return fail('bad-checksum', 'Recovery kit checksum does not match');
  return bitsFromCrockford(secretChars);
};

export const recoveryBoxKey = (secret: Uint8Array, keyspace: string): Promise<CryptoKey> =>
  hkdfAesKey(assertSecret(secret), utf8(assertKeyspaceId(keyspace)), `${LABEL} recovery box`);

export const recoveryAdmission = (secret: Uint8Array, keyspace: string): Promise<Uint8Array> =>
  hkdfBytes(assertSecret(secret), utf8(assertKeyspaceId(keyspace)), `${LABEL} recovery auth`);

export const recoveryAdmissionHash = async (admission: Uint8Array): Promise<Uint8Array> => sha256(admission);

export const recoveryBoxSchema = z.strictObject({
  v: z.literal(1),
  keyspace: z.string(),
  incarnation: z.string(),
  encPrivateJwk: ecPrivateJwkSchema,
  signPrivateJwk: ecPrivateJwkSchema,
  firstHead: base64UrlBytesSchema(32),
  sinceSeq: sequenceSchema,
});
export type RecoveryBox = z.infer<typeof recoveryBoxSchema>;

const boxAad = (keyspace: string): Uint8Array => aad(`${LABEL} recovery box`, new Uint8Array([RECOVERY_BOX_FORMAT]), keyspace);

export type RecoveryBoxContents = {
  keyspace: string;
  incarnation: string;
  encPrivateJwk: EcPrivateJwk;
  signPrivateJwk: EcPrivateJwk;
  firstHead: string;
  sinceSeq: number;
};

export const sealRecoveryBox = async (secret: Uint8Array, contents: RecoveryBoxContents, nonce: Uint8Array = randomBytes(12)): Promise<Uint8Array> => {
  const plaintext = encodeCanonicalJson(recoveryBoxSchema, { v: 1, ...contents });
  const ciphertext = await aesGcmEncrypt(await recoveryBoxKey(secret, contents.keyspace), nonce, plaintext, boxAad(contents.keyspace));
  return concat(new Uint8Array([RECOVERY_BOX_FORMAT]), nonce, ciphertext);
};

export const openRecoveryBox = async (secret: Uint8Array, keyspace: string, box: Uint8Array): Promise<RecoveryBoxContents> => {
  if (box.length < 1 + 12 + 16 || box[0] !== RECOVERY_BOX_FORMAT) return fail('unsupported-format', 'Unknown recovery box format');
  const plaintext = await aesGcmDecrypt(await recoveryBoxKey(secret, keyspace), box.subarray(1, 13), box.subarray(13), boxAad(keyspace));
  const { v: _version, ...contents } = parseCanonicalJson(plaintext, recoveryBoxSchema);
  if (contents.keyspace !== keyspace) return fail('payload-mismatch', 'Recovery box is for another keyspace');
  return contents;
};
