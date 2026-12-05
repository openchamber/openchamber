import { aad, bytesEqual, crockfordFromBits, groupCode, normalizeCrockford, randomBytes, utf8 } from './bytes.ts';
import { PUBLIC_KEY_BYTES } from './device-keys.ts';
import { fail } from './errors.ts';
import { assertDeviceId, assertKeyspaceId } from './ids.ts';
import { hkdfHmacKey, hmacSha256, LABEL, owned } from './kdf.ts';

export const ENROLMENT_CODE_LENGTH = 12;
export const ENROLMENT_PBKDF2_ITERATIONS = 600_000;
export const ENROLMENT_NONCE_BYTES = 16;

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

export type EnrolmentTagInput = {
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
