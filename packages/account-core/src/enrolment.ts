import { aad, bytesEqual, crockfordFromBits, groupCode, normalizeCrockford, randomBytes, utf8 } from './bytes.ts';
import { PUBLIC_KEY_BYTES } from './device-keys.ts';
import { fail } from './errors.ts';
import { assertDeviceId, assertKeyspaceId } from './ids.ts';
import { hkdfHmacKey, hmacSha256, LABEL, owned, sha256 } from './kdf.ts';

const ENROLMENT_CODE_LENGTH = 12;
const ENROLMENT_PBKDF2_ITERATIONS = 600_000;
export const ENROLMENT_NONCE_BYTES = 16;
const ENROLMENT_MATCH_DIGITS = 6;

const digitsOf = (bytes: Uint8Array): string => {
  const value = ((bytes[0]! << 24) | (bytes[1]! << 16) | (bytes[2]! << 8) | bytes[3]!) >>> 0;
  return String(value % 10 ** ENROLMENT_MATCH_DIGITS).padStart(ENROLMENT_MATCH_DIGITS, '0');
};

export const generateEnrolmentCode = (): string => crockfordFromBits(randomBytes(8), ENROLMENT_CODE_LENGTH * 5);

export const formatEnrolmentCode = (code: string): string => groupCode(normalizeEnrolmentCode(code));

export const normalizeEnrolmentCode = (input: string): string => normalizeCrockford(input, ENROLMENT_CODE_LENGTH);

export const enrolmentCodeKey = async (code: string, enrolNonce: Uint8Array): Promise<Uint8Array> => {
  if (enrolNonce.length !== ENROLMENT_NONCE_BYTES) return fail('invalid-input', 'Enrolment nonce must be 16 bytes');
  const password = await crypto.subtle.importKey('raw', owned(utf8(normalizeEnrolmentCode(code))), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: owned(aad(`${LABEL} enrol`, enrolNonce)), iterations: ENROLMENT_PBKDF2_ITERATIONS },
    password,
    256,
  );
  return new Uint8Array(bits);
};

type EnrolmentTagInput = {
  codeKey: Uint8Array;
  keyspace: string;
  enrolmentId: string;
  deviceId: string;
  encPub: Uint8Array;
  signPub: Uint8Array;
};

export const enrolmentTag = async (input: EnrolmentTagInput): Promise<Uint8Array> => {
  if (input.codeKey.length !== 32) return fail('invalid-input', 'Code key must be 32 bytes');
  if (input.encPub.length !== PUBLIC_KEY_BYTES || input.signPub.length !== PUBLIC_KEY_BYTES) return fail('invalid-input', 'Public keys are 65 bytes');
  const key = await hkdfHmacKey(input.codeKey, new Uint8Array(0), `${LABEL} enrol tag`);
  return hmacSha256(key, aad(`${LABEL} enrol tag`, assertKeyspaceId(input.keyspace), assertDeviceId(input.enrolmentId),
    assertDeviceId(input.deviceId), input.encPub, input.signPub));
};

export const enrolmentTagMatches = async (input: EnrolmentTagInput, tag: Uint8Array): Promise<boolean> =>
  bytesEqual(await enrolmentTag(input), tag);

export const enrolmentCheckCode = async (input: EnrolmentTagInput): Promise<string> => {
  if (input.codeKey.length !== 32) return fail('invalid-input', 'Code key must be 32 bytes');
  const key = await hkdfHmacKey(input.codeKey, new Uint8Array(0), `${LABEL} enrol check`);
  return digitsOf(await hmacSha256(key, aad(`${LABEL} enrol check`, assertKeyspaceId(input.keyspace), assertDeviceId(input.enrolmentId),
    assertDeviceId(input.deviceId), input.encPub, input.signPub)));
};

export const ENROLMENT_SECRET_BYTES = 32;

export const enrolmentCommit = (secret: Uint8Array): Promise<Uint8Array> => {
  if (secret.length !== ENROLMENT_SECRET_BYTES) return fail('invalid-input', 'Enrolment secret must be 32 bytes');
  return sha256(secret);
};

type EnrolmentMatchInput = {
  secret: Uint8Array;
  nonce: Uint8Array;
  enrolmentId: string;
  encPub: Uint8Array;
  signPub: Uint8Array;
  approverSignPub: Uint8Array;
};

export const enrolmentMatchCode = async (input: EnrolmentMatchInput): Promise<string> => {
  if (input.secret.length !== ENROLMENT_SECRET_BYTES || input.nonce.length !== ENROLMENT_SECRET_BYTES) {
    return fail('invalid-input', 'Enrolment secret and challenge are 32 bytes');
  }
  if ([input.encPub, input.signPub, input.approverSignPub].some((key) => key.length !== PUBLIC_KEY_BYTES)) return fail('invalid-input', 'Public keys are 65 bytes');
  return digitsOf(await sha256(aad(`${LABEL} enrol match`, assertDeviceId(input.enrolmentId), input.encPub, input.signPub, input.approverSignPub, input.nonce, input.secret)));
};

export const enrolmentMatchChoices = async (code: string, seed: Uint8Array): Promise<string[]> => {
  const choices = [code];
  for (let index = 0; choices.length < 3; index++) {
    const decoy = digitsOf(await sha256(aad(`${LABEL} enrol match decoy`, seed, utf8(String(index)))));
    if (!choices.includes(decoy)) choices.push(decoy);
  }
  const at = (seed[0] ?? 0) % choices.length;
  return [...choices.slice(1, at + 1), code, ...choices.slice(at + 1)];
};
