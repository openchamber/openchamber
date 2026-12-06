import { z } from 'zod';

import { aad, concat, fromBase64Url, randomBytes, toBase64Url } from './bytes.ts';
import { ecdsaVerify, type SharedSecretSource } from './device-keys.ts';
import { fail } from './errors.ts';
import { base64UrlBytesSchema, encodeCanonicalJson, jsonValueSchema, parseCanonicalJson, type JsonValue } from './json.ts';
import { aesGcmDecrypt, aesGcmEncrypt, hkdfAesKey, sha256 } from './kdf.ts';
import { openWrap, sealWrap } from './wrap.ts';

const PAGE_LABEL = 'openchamber-page-v1';
const PAGE_BLOB_VERSION = 0x01;
export const PAGE_SHARE_ID_BYTES = 16;

export const pageKindSchema = z.enum(['page', 'questionnaire', 'message', 'plan']);
export type PageKind = z.infer<typeof pageKindSchema>;

const senderSchema = z.object({ accountId: z.string().min(1).max(64), root: base64UrlBytesSchema(32), deviceId: z.string().min(1).max(64), name: z.string().max(80) });
const recipientSchema = z.object({ accountId: z.string().min(1).max(64), root: base64UrlBytesSchema(32), headDigest: base64UrlBytesSchema(32) });

export const pageContextSchema = z.object({
  v: z.literal(1),
  shareId: base64UrlBytesSchema(PAGE_SHARE_ID_BYTES),
  kind: pageKindSchema,
  wantsAnswer: z.boolean(),
  deadline: z.number().int().min(0),
  from: senderSchema,
  to: recipientSchema,
});
export type PageContext = z.infer<typeof pageContextSchema>;

export const newPageShareId = (): string => toBase64Url(randomBytes(PAGE_SHARE_ID_BYTES));
export const newPageKey = (): Uint8Array => randomBytes(32);

export const encodePageContext = (context: PageContext): Uint8Array => encodeCanonicalJson(pageContextSchema, context);
export const parsePageContext = (bytes: Uint8Array): PageContext => parseCanonicalJson(bytes, pageContextSchema);
export const pageContextDigest = async (contextBytes: Uint8Array): Promise<Uint8Array> => sha256(aad(`${PAGE_LABEL} context`, contextBytes));

const keyFor = (pageKey: Uint8Array, ctx: Uint8Array, purpose: 'document' | 'answer') => hkdfAesKey(pageKey, ctx, `${PAGE_LABEL} ${purpose}`);

const seal = async (key: CryptoKey, plaintext: Uint8Array, additional: Uint8Array): Promise<Uint8Array> => {
  const nonce = randomBytes(12);
  return concat(new Uint8Array([PAGE_BLOB_VERSION]), nonce, await aesGcmEncrypt(key, nonce, plaintext, additional));
};

const open = async (key: CryptoKey, blob: Uint8Array, additional: Uint8Array): Promise<Uint8Array> => {
  if (blob.length < 1 + 12 + 16 || blob[0] !== PAGE_BLOB_VERSION) return fail('unsupported-format', 'Unknown page blob');
  return aesGcmDecrypt(key, blob.subarray(1, 13), blob.subarray(13), additional);
};

const utf8 = new TextEncoder();
const fromUtf8 = new TextDecoder('utf-8', { fatal: true });

const readJson = (bytes: Uint8Array): JsonValue => {
  try {
    return jsonValueSchema.parse(JSON.parse(fromUtf8.decode(bytes)));
  } catch (error) {
    return fail('bad-ciphertext', 'The page did not hold JSON', error instanceof Error ? error : undefined);
  }
};

export const sealPageDocument = async (pageKey: Uint8Array, ctx: Uint8Array, document: JsonValue): Promise<Uint8Array> =>
  seal(await keyFor(pageKey, ctx, 'document'), utf8.encode(JSON.stringify(document)), aad(`${PAGE_LABEL} document`, ctx));

export const openPageDocument = async (pageKey: Uint8Array, ctx: Uint8Array, blob: Uint8Array): Promise<JsonValue> =>
  readJson(await open(await keyFor(pageKey, ctx, 'document'), blob, aad(`${PAGE_LABEL} document`, ctx)));

const wrapPayloadSchema = z.object({ v: z.literal(1), shareId: base64UrlBytesSchema(PAGE_SHARE_ID_BYTES), key: base64UrlBytesSchema(32) });

const wrapContext = (context: PageContext, ctx: Uint8Array, deviceId: string) => ({
  purpose: 'page-key' as const, keyspace: `acct:${context.to.accountId}`, incarnation: '', generation: 1, binding: `${deviceId}:${toBase64Url(ctx)}`,
});

export const wrapPageKey = async (input: {
  pageKey: Uint8Array; context: PageContext; ctx: Uint8Array; incarnation: string; deviceId: string; encPub: Uint8Array;
}): Promise<Uint8Array> => sealWrap({
  ...wrapContext(input.context, input.ctx, input.deviceId), incarnation: input.incarnation, mode: 'sealed', recipientPublicKey: input.encPub,
  payload: encodeCanonicalJson(wrapPayloadSchema, { v: 1, shareId: input.context.shareId, key: toBase64Url(input.pageKey) }),
});

export const unwrapPageKey = async (input: {
  wrap: Uint8Array; context: PageContext; ctx: Uint8Array; incarnation: string; deviceId: string; recipient: SharedSecretSource;
}): Promise<Uint8Array> => {
  const payload = parseCanonicalJson(await openWrap({
    ...wrapContext(input.context, input.ctx, input.deviceId), incarnation: input.incarnation, mode: 'sealed', wrap: input.wrap, recipient: input.recipient,
  }), wrapPayloadSchema);
  if (payload.shareId !== input.context.shareId) return fail('payload-mismatch', 'The key belongs to another page');
  return fromBase64Url(payload.key);
};

export const pageManifestMessage = async (ctx: Uint8Array, documentBlob: Uint8Array): Promise<Uint8Array> =>
  sha256(aad(`${PAGE_LABEL} manifest`, ctx, await sha256(documentBlob)));

export const verifyPageManifest = async (signPub: Uint8Array, ctx: Uint8Array, documentBlob: Uint8Array, signature: Uint8Array): Promise<Uint8Array> => {
  const message = await pageManifestMessage(ctx, documentBlob);
  if (!await ecdsaVerify(signPub, signature, message)) return fail('bad-signature', 'The page was not signed by the sending device');
  return message;
};

export const pageAnswerSchema = z.object({ v: z.literal(1), data: jsonValueSchema, summary: z.string().max(500), submittedAt: z.number().int().min(0) });
export type PageAnswer = z.infer<typeof pageAnswerSchema>;

export const sealPageAnswer = async (pageKey: Uint8Array, ctx: Uint8Array, deviceId: string, answer: PageAnswer): Promise<Uint8Array> =>
  seal(await keyFor(pageKey, ctx, 'answer'), utf8.encode(JSON.stringify(pageAnswerSchema.parse(answer))), aad(`${PAGE_LABEL} answer`, ctx, deviceId));

export const openPageAnswer = async (pageKey: Uint8Array, ctx: Uint8Array, deviceId: string, blob: Uint8Array): Promise<PageAnswer> => {
  const value = readJson(await open(await keyFor(pageKey, ctx, 'answer'), blob, aad(`${PAGE_LABEL} answer`, ctx, deviceId)));
  const parsed = pageAnswerSchema.safeParse(value);
  return parsed.success ? parsed.data : fail('bad-ciphertext', 'The answer is not an answer');
};

export const pageAnswerMessage = async (manifestMessage: Uint8Array, deviceId: string, answerBlob: Uint8Array): Promise<Uint8Array> =>
  sha256(aad(`${PAGE_LABEL} answer signature`, manifestMessage, deviceId, await sha256(answerBlob)));

export const verifyPageAnswer = async (signPub: Uint8Array, manifestMessage: Uint8Array, deviceId: string, answerBlob: Uint8Array, signature: Uint8Array): Promise<void> => {
  if (!await ecdsaVerify(signPub, signature, await pageAnswerMessage(manifestMessage, deviceId, answerBlob))) {
    fail('bad-signature', 'The answer was not signed by that device');
  }
};
