import {
  aad,
  aesGcmEncrypt,
  concat,
  exportEcPrivateJwk,
  exportRawPublicKey,
  fromBase64Url,
  generateEcdhPair,
  generateEcdsaPair,
  importEcdhPrivateJwk,
  importEcdsaPrivateJwk,
  LABEL,
  namespaceDataKey,
  publicKeyFromPrivateJwk,
  softwareDeviceKeysFromJwk,
  toBase64Url,
  uint32,
  type DeviceKeys,
  type EcPrivateJwk,
  type ObjectAddress,
} from '../src/index.ts';

export type DeviceFixture = { id: string; encJwk: EcPrivateJwk; signJwk: EcPrivateJwk; encPub: string; signPub: string };

export const b64 = toBase64Url;
export const unb64 = fromBase64Url;

export const newDeviceFixture = async (id: string): Promise<DeviceFixture> => {
  const enc = await generateEcdhPair(true);
  const sign = await generateEcdsaPair(true);
  return {
    id,
    encJwk: await exportEcPrivateJwk(enc.privateKey),
    signJwk: await exportEcPrivateJwk(sign.privateKey),
    encPub: b64(await exportRawPublicKey(enc.publicKey)),
    signPub: b64(await exportRawPublicKey(sign.publicKey)),
  };
};

export const deviceKeysOf = (fixture: DeviceFixture): Promise<DeviceKeys> => softwareDeviceKeysFromJwk(fixture.encJwk, fixture.signJwk);

export const ephemeralPair = async (jwk: EcPrivateJwk): Promise<CryptoKeyPair> => {
  const privateKey = await importEcdhPrivateJwk(jwk);
  const publicKey = await crypto.subtle.importKey('raw', new Uint8Array(await publicKeyFromPrivateJwk(jwk, 'ecdh')), { name: 'ECDH', namedCurve: 'P-256' }, true, []);
  return { privateKey, publicKey };
};

export const signerOf = async (jwk: EcPrivateJwk) => {
  const key = await importEcdsaPrivateJwk(jwk);
  return {
    sign: async (message: Uint8Array) => new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new Uint8Array(message))),
  };
};

export const rawEnvelope = async (adk: Uint8Array, address: ObjectAddress, flags: number, generation: number, nonce: Uint8Array, frame: Uint8Array): Promise<Uint8Array> => {
  const key = await namespaceDataKey(adk, address.keyspace, address.incarnation, address.namespace);
  const fixed = concat(new Uint8Array([1, flags]), uint32(generation));
  const ciphertext = await aesGcmEncrypt(key, nonce, frame, aad(`${LABEL} object`, fixed, address.keyspace, address.incarnation, address.namespace, address.oid));
  return concat(fixed, nonce, ciphertext);
};

export const flipByte = (bytes: Uint8Array, index: number): Uint8Array => {
  const out = new Uint8Array(bytes);
  out[index] = (out[index] ?? 0) ^ 0x01;
  return out;
};
