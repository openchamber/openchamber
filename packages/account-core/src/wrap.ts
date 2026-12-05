import { z } from 'zod';

import { aad, concat, fromBase64Url, randomBytes, toBase64Url, uint32 } from './bytes.ts';
import { ecdhSharedSecret, exportRawPublicKey, generateEcdhPair, keyId, PUBLIC_KEY_BYTES, type SharedSecretSource } from './device-keys.ts';
import { fail } from './errors.ts';
import { assertIncarnation, assertKeyspaceId } from './ids.ts';
import { base64UrlBytesSchema, encodeCanonicalJson, parseCanonicalJson, positiveUint32Schema } from './json.ts';
import { aesGcmDecrypt, aesGcmEncrypt, hkdfAesKey, LABEL, sha256 } from './kdf.ts';

export const WRAP_FORMAT = 0x01;
export const WRAP_MODE_SEALED = 0x01;
export const WRAP_MODE_CODE_BOUND = 0x02;
const WRAP_PREFIX_BYTES = 2 + PUBLIC_KEY_BYTES + 12;

export type WrapPurpose = 'device-key' | 'recovery-key' | 'org-admin-private' | 'sealed-record' | 'page-key';
export type WrapMode = 'sealed' | 'code-bound';

export type WrapContext = {
  purpose: WrapPurpose;
  keyspace: string;
  incarnation: string;
  generation: number;
  binding: string;
};

export type SealWrapInput = WrapContext & {
  recipientPublicKey: Uint8Array;
  mode: WrapMode;
  codeKey?: Uint8Array | undefined;
  payload: Uint8Array;
  ephemeral?: CryptoKeyPair | undefined;
  nonce?: Uint8Array | undefined;
};

export type OpenWrapInput = WrapContext & {
  wrap: Uint8Array;
  recipient: SharedSecretSource;
  mode: WrapMode;
  codeKey?: Uint8Array | undefined;
};

const modeByte = (mode: WrapMode): number => (mode === 'sealed' ? WRAP_MODE_SEALED : WRAP_MODE_CODE_BOUND);

const wrapIkm = (mode: WrapMode, shared: Uint8Array, codeKey: Uint8Array | undefined): Uint8Array => {
  if (mode === 'sealed') {
    if (codeKey) return fail('invalid-input', 'A sealed wrap takes no code key');
    return shared;
  }
  if (!codeKey || codeKey.length !== 32) return fail('invalid-input', 'A code-bound wrap needs a 32-byte code key');
  return concat(shared, codeKey);
};

const wrapKey = async (prefix: Uint8Array, ephemeralPublic: Uint8Array, recipientPublic: Uint8Array, ikm: Uint8Array, purpose: WrapPurpose) =>
  hkdfAesKey(ikm, await sha256(concat(prefix, ephemeralPublic, recipientPublic)), `${LABEL} wrap ${purpose}`);

const wrapAad = async (context: WrapContext, recipientPublic: Uint8Array): Promise<Uint8Array> =>
  aad(`${LABEL} wrap`, context.purpose, assertKeyspaceId(context.keyspace), assertIncarnation(context.incarnation),
    uint32(context.generation), await keyId(recipientPublic), context.binding);

const assertBinding = (mode: WrapMode, binding: string, purpose: WrapPurpose): void => {
  if (mode === 'code-bound' && binding.length === 0) fail('invalid-input', 'A code-bound wrap is bound to an enrolment id');
  if (mode === 'sealed' && purpose === 'page-key' && binding.length === 0) fail('invalid-input', 'A page key wrap is bound to its share and device');
  if (mode === 'sealed' && purpose !== 'page-key' && binding.length !== 0) fail('invalid-input', 'A sealed wrap has no binding');
};

export const sealWrap = async (input: SealWrapInput): Promise<Uint8Array> => {
  assertBinding(input.mode, input.binding, input.purpose);
  const ephemeral = input.ephemeral ?? await generateEcdhPair(false);
  const ephemeralPublic = await exportRawPublicKey(ephemeral.publicKey);
  const shared = await ecdhSharedSecret(ephemeral.privateKey, input.recipientPublicKey);
  const prefix = new Uint8Array([WRAP_FORMAT, modeByte(input.mode)]);
  const key = await wrapKey(prefix, ephemeralPublic, input.recipientPublicKey, wrapIkm(input.mode, shared, input.codeKey), input.purpose);
  const nonce = input.nonce ?? randomBytes(12);
  const ciphertext = await aesGcmEncrypt(key, nonce, input.payload, await wrapAad(input, input.recipientPublicKey));
  return concat(prefix, ephemeralPublic, nonce, ciphertext);
};

export const openWrap = async (input: OpenWrapInput): Promise<Uint8Array> => {
  const { wrap } = input;
  if (wrap.length < WRAP_PREFIX_BYTES + 16) return fail('unsupported-format', 'Wrap too short');
  if (wrap[0] !== WRAP_FORMAT) return fail('unsupported-format', 'Unknown wrap format');
  if (wrap[1] !== WRAP_MODE_SEALED && wrap[1] !== WRAP_MODE_CODE_BOUND) return fail('unsupported-format', 'Unknown wrap mode');
  if (wrap[1] !== modeByte(input.mode)) return fail('payload-mismatch', 'Wrap mode is not the expected one');
  assertBinding(input.mode, input.binding, input.purpose);
  const ephemeralPublic = wrap.subarray(2, 2 + PUBLIC_KEY_BYTES);
  const nonce = wrap.subarray(2 + PUBLIC_KEY_BYTES, WRAP_PREFIX_BYTES);
  const recipientPublic = input.recipient.encPublicKey;
  let shared: Uint8Array;
  try {
    shared = await input.recipient.deriveSharedSecret(ephemeralPublic);
  } catch (error) {
    return fail('unsupported-format', 'Wrap carries an invalid ephemeral key', error instanceof Error ? error : undefined);
  }
  if (shared.length !== 32) return fail('invalid-input', 'Shared secret must be 32 bytes');
  const key = await wrapKey(wrap.subarray(0, 2), ephemeralPublic, recipientPublic, wrapIkm(input.mode, shared, input.codeKey), input.purpose);
  return aesGcmDecrypt(key, nonce, wrap.subarray(WRAP_PREFIX_BYTES), await wrapAad(input, recipientPublic));
};

export const keyGrantSchema = z.strictObject({
  v: z.literal(1),
  keyspace: z.string(),
  incarnation: z.string(),
  generation: positiveUint32Schema,
  key: base64UrlBytesSchema(32),
  head: base64UrlBytesSchema(32),
});
export type KeyGrant = z.infer<typeof keyGrantSchema>;

export type KeyGrantInput = Omit<SealWrapInput, 'payload' | 'purpose'> & {
  purpose: 'device-key' | 'recovery-key';
  key: Uint8Array;
  head: string;
};

export const sealKeyGrant = (input: KeyGrantInput): Promise<Uint8Array> => sealWrap({
  ...input,
  payload: encodeCanonicalJson(keyGrantSchema, {
    v: 1, keyspace: input.keyspace, incarnation: input.incarnation, generation: input.generation,
    key: toBase64Url(input.key), head: input.head,
  }),
});

export type OpenKeyGrantInput = Omit<OpenWrapInput, 'purpose'> & {
  purpose: 'device-key' | 'recovery-key';
  expectedHead?: string | undefined;
};

export type OpenedKeyGrant = { key: Uint8Array; head: string };

export const openKeyGrant = async (input: OpenKeyGrantInput): Promise<OpenedKeyGrant> => {
  const grant = parseCanonicalJson(await openWrap(input), keyGrantSchema);
  if (grant.keyspace !== input.keyspace || grant.incarnation !== input.incarnation || grant.generation !== input.generation) {
    return fail('payload-mismatch', 'Key grant is for another keyspace or generation');
  }
  if (input.expectedHead !== undefined && grant.head !== input.expectedHead) return fail('payload-mismatch', 'Key grant is for another head');
  return { key: fromBase64Url(grant.key), head: grant.head };
};
