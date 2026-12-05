import { z } from 'zod';

import { aad, toBase64Url } from './bytes.ts';
import { fail } from './errors.ts';
import { base64UrlBytesSchema } from './json.ts';
import { LABEL, owned, sha256 } from './kdf.ts';

const coordinateSchema = base64UrlBytesSchema(32);

export const ecPrivateJwkSchema = z.strictObject({
  kty: z.literal('EC'),
  crv: z.literal('P-256'),
  x: coordinateSchema,
  y: coordinateSchema,
  d: coordinateSchema,
});
export type EcPrivateJwk = z.infer<typeof ecPrivateJwkSchema>;

export const toEcPrivateJwk = (jwk: JsonWebKey): EcPrivateJwk => {
  const result = ecPrivateJwkSchema.safeParse({ kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y, d: jwk.d });
  return result.success ? result.data : fail('invalid-input', 'Not a P-256 private key');
};

export const exportEcPrivateJwk = async (key: CryptoKey): Promise<EcPrivateJwk> =>
  toEcPrivateJwk(await crypto.subtle.exportKey('jwk', key));

export const PUBLIC_KEY_BYTES = 65;
export const SIGNATURE_BYTES = 64;

export interface DeviceKeys {
  encPublicKey: Uint8Array;
  signPublicKey: Uint8Array;
  deriveSharedSecret(peerPublicKey: Uint8Array): Promise<Uint8Array>;
  sign(message: Uint8Array): Promise<Uint8Array>;
}

export interface Signer {
  sign(message: Uint8Array): Promise<Uint8Array>;
}

export interface SharedSecretSource {
  encPublicKey: Uint8Array;
  deriveSharedSecret(peerPublicKey: Uint8Array): Promise<Uint8Array>;
}

const ECDH = { name: 'ECDH', namedCurve: 'P-256' } as const;
const ECDSA = { name: 'ECDSA', namedCurve: 'P-256' } as const;

const assertRawPoint = (raw: Uint8Array): Uint8Array => {
  if (raw.length !== PUBLIC_KEY_BYTES || raw[0] !== 0x04) return fail('invalid-input', 'Public key is not an uncompressed P-256 point');
  return raw;
};

const importPoint = async (raw: Uint8Array, algorithm: typeof ECDH | typeof ECDSA, usages: KeyUsage[]): Promise<CryptoKey> => {
  try {
    return await crypto.subtle.importKey('raw', owned(assertRawPoint(raw)), algorithm, true, usages);
  } catch (error) {
    return fail('invalid-input', 'Public key is not on P-256', error instanceof Error ? error : undefined);
  }
};

export const importEcdhPublicKey = (raw: Uint8Array): Promise<CryptoKey> => importPoint(raw, ECDH, []);
export const importEcdsaPublicKey = (raw: Uint8Array): Promise<CryptoKey> => importPoint(raw, ECDSA, ['verify']);

export const exportRawPublicKey = async (key: CryptoKey): Promise<Uint8Array> =>
  new Uint8Array(await crypto.subtle.exportKey('raw', key));

export const keyId = async (rawPublicKey: Uint8Array): Promise<string> =>
  toBase64Url(await sha256(assertRawPoint(rawPublicKey)));

export const ecdhSharedSecret = async (privateKey: CryptoKey, peerPublicKey: Uint8Array): Promise<Uint8Array> => {
  const bits = await crypto.subtle.deriveBits({ name: 'ECDH', public: await importEcdhPublicKey(peerPublicKey) }, privateKey, 256);
  return new Uint8Array(bits);
};

export const ecdsaSign = async (privateKey: CryptoKey, message: Uint8Array): Promise<Uint8Array> =>
  new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, privateKey, owned(message)));

export const ecdsaVerify = async (rawPublicKey: Uint8Array, signature: Uint8Array, message: Uint8Array): Promise<boolean> => {
  if (signature.length !== SIGNATURE_BYTES) return false;
  const key = await importEcdsaPublicKey(rawPublicKey);
  return crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, owned(signature), owned(message));
};

export const generateEcdhPair = (extractable: boolean): Promise<CryptoKeyPair> =>
  crypto.subtle.generateKey(ECDH, extractable, ['deriveBits']);

export const generateEcdsaPair = (extractable: boolean): Promise<CryptoKeyPair> =>
  crypto.subtle.generateKey(ECDSA, extractable, ['sign', 'verify']);

export const importEcdhPrivateJwk = (jwk: EcPrivateJwk, extractable = false): Promise<CryptoKey> =>
  crypto.subtle.importKey('jwk', jwk, ECDH, extractable, ['deriveBits']);

export const importEcdsaPrivateJwk = (jwk: EcPrivateJwk, extractable = false): Promise<CryptoKey> =>
  crypto.subtle.importKey('jwk', jwk, ECDSA, extractable, ['sign']);

export const publicKeyFromPrivateJwk = async (jwk: EcPrivateJwk, kind: 'ecdh' | 'ecdsa'): Promise<Uint8Array> => {
  const publicJwk = { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y };
  return exportRawPublicKey(await crypto.subtle.importKey('jwk', publicJwk, kind === 'ecdh' ? ECDH : ECDSA, true, kind === 'ecdh' ? [] : ['verify']));
};

export const signWithAad = (signer: Signer, label: string, bytes: Uint8Array): Promise<Uint8Array> =>
  signer.sign(aad(`${LABEL} ${label}`, bytes));

export const softwareDeviceKeys = async (encryption: CryptoKeyPair, signing: CryptoKeyPair): Promise<DeviceKeys> => ({
  encPublicKey: await exportRawPublicKey(encryption.publicKey),
  signPublicKey: await exportRawPublicKey(signing.publicKey),
  deriveSharedSecret: (peer) => ecdhSharedSecret(encryption.privateKey, peer),
  sign: (message) => ecdsaSign(signing.privateKey, message),
});

export const softwareDeviceKeysFromJwk = async (encPrivateJwk: EcPrivateJwk, signPrivateJwk: EcPrivateJwk): Promise<DeviceKeys> => {
  const encPrivate = await importEcdhPrivateJwk(encPrivateJwk);
  const signPrivate = await importEcdsaPrivateJwk(signPrivateJwk);
  return {
    encPublicKey: await publicKeyFromPrivateJwk(encPrivateJwk, 'ecdh'),
    signPublicKey: await publicKeyFromPrivateJwk(signPrivateJwk, 'ecdsa'),
    deriveSharedSecret: (peer) => ecdhSharedSecret(encPrivate, peer),
    sign: (message) => ecdsaSign(signPrivate, message),
  };
};
