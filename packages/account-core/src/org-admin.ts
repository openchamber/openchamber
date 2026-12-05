import { z } from 'zod';

import { concat, fromBase64Url, randomBytes, readUint16, toBase64Url, uint16 } from './bytes.ts';
import type { SharedSecretSource } from './device-keys.ts';
import { openObject, readEnvelopeInfo, sealObject, type Compression, type ObjectHeader } from './envelope.ts';
import { fail } from './errors.ts';
import { assertNamespace, isOrgAdminKeyspace } from './ids.ts';
import { base64UrlBytesSchema, encodeCanonicalJson, parseCanonicalJson } from './json.ts';
import { importAesKey } from './kdf.ts';
import { openWrap, sealWrap } from './wrap.ts';

export const SEALED_RECORD_FORMAT = 0x01;

export const sealedRecordPayloadSchema = z.strictObject({
  v: z.literal(1),
  contentKey: base64UrlBytesSchema(32),
  org: z.string().regex(/^[A-Za-z0-9_-]+$/),
  kind: z.string(),
  recordId: base64UrlBytesSchema(16),
});

const orgIdOf = (keyspace: string): string => {
  if (!isOrgAdminKeyspace(keyspace)) return fail('invalid-input', 'Not an org admin keyspace');
  return keyspace.split(':')[1] ?? '';
};

const recordNamespace = (kind: string): string => assertNamespace(`org-admin-${kind}`);

export type SealRecordInput = {
  keyspace: string;
  incarnation: string;
  generation: number;
  orgEncPub: Uint8Array;
  kind: string;
  account: string;
  device: string;
  key: string;
  contentType: string;
  at: number;
  body: Uint8Array;
  compression?: Compression;
  ephemeral?: CryptoKeyPair;
  contentKey?: Uint8Array;
  recordId?: Uint8Array;
  wrapNonce?: Uint8Array;
  nonce?: Uint8Array;
};

export const sealRecord = async (input: SealRecordInput): Promise<Uint8Array> => {
  const contentKey = input.contentKey ?? randomBytes(32);
  const recordId = toBase64Url(input.recordId ?? randomBytes(16));
  const namespace = recordNamespace(input.kind);
  const wrap = await sealWrap({
    purpose: 'sealed-record', mode: 'sealed', binding: '', keyspace: input.keyspace, incarnation: input.incarnation,
    generation: input.generation, recipientPublicKey: input.orgEncPub,
    payload: encodeCanonicalJson(sealedRecordPayloadSchema, {
      v: 1, contentKey: toBase64Url(contentKey), org: orgIdOf(input.keyspace), kind: input.kind, recordId,
    }),
    ephemeral: input.ephemeral,
    nonce: input.wrapNonce,
  });
  const header: ObjectHeader = {
    k: input.key, s: 1, q: 1, t: input.at, d: input.device, del: false, ct: input.contentType, m: { account: input.account },
  };
  const envelope = await sealObject({
    key: await importAesKey(contentKey), generation: input.generation,
    address: { keyspace: input.keyspace, incarnation: input.incarnation, namespace, oid: recordId },
    header, body: input.body, compress: input.compression ? 'auto' : 'never', pad: false,
    compression: input.compression,
    nonce: input.nonce,
  });
  return concat(new Uint8Array([SEALED_RECORD_FORMAT]), uint16(wrap.length), wrap, envelope);
};

export type OpenRecordInput = {
  record: Uint8Array;
  keyspace: string;
  incarnation: string;
  orgKeyFor: (generation: number) => Promise<SharedSecretSource>;
  compression?: Compression;
};

export type OpenedRecord = { kind: string; recordId: string; account: string; header: ObjectHeader; body: Uint8Array };

export const openRecord = async (input: OpenRecordInput): Promise<OpenedRecord> => {
  const { record } = input;
  if (record[0] !== SEALED_RECORD_FORMAT) return fail('unsupported-format', 'Unknown sealed record format');
  const wrapLength = readUint16(record, 1);
  if (3 + wrapLength > record.length) return fail('unsupported-format', 'Sealed record wrap does not fit');
  const wrap = record.subarray(3, 3 + wrapLength);
  const envelope = record.subarray(3 + wrapLength);
  const { generation } = readEnvelopeInfo(envelope);
  const payload = parseCanonicalJson(await openWrap({
    wrap, recipient: await input.orgKeyFor(generation), mode: 'sealed', purpose: 'sealed-record', binding: '',
    keyspace: input.keyspace, incarnation: input.incarnation, generation,
  }), sealedRecordPayloadSchema);
  if (payload.org !== orgIdOf(input.keyspace)) return fail('payload-mismatch', 'Sealed record is for another org');
  const contentKey = await importAesKey(fromBase64Url(payload.contentKey));
  const opened = await openObject({
    envelope,
    address: { keyspace: input.keyspace, incarnation: input.incarnation, namespace: recordNamespace(payload.kind), oid: payload.recordId },
    keyFor: async () => contentKey,
    compression: input.compression,
  });
  const account = z.string().min(1).safeParse(opened.header.m.account);
  if (opened.header.q !== 1 || opened.header.del || !account.success) {
    return fail('unsupported-format', 'Sealed record header is not a member record');
  }
  return { kind: payload.kind, recordId: payload.recordId, account: account.data, header: opened.header, body: opened.body };
};
