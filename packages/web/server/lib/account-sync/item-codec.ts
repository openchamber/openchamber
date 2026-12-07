import { createHmac } from 'node:crypto';

import { jsonObjectSchema } from '@openchamber/account-core';
import { z } from 'zod';

import type { ItemBody } from './contracts.js';

const storedMetaSchema = z.object({ ct: z.string(), m: jsonObjectSchema });

const canonicalMeta = (item: ItemBody): string => {
  const sortKeys = (value: ItemBody['meta']): string => JSON.stringify(Object.fromEntries(Object.entries(value).sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))));
  return sortKeys(item.meta);
};

const lengthPrefixed = (part: Buffer): Buffer => {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(part.length, 0);
  return Buffer.concat([length, part]);
};

export const hashItem = (hashKey: string, item: ItemBody): string =>
  createHmac('sha256', Buffer.from(hashKey, 'base64url'))
    .update(lengthPrefixed(Buffer.from(item.contentType, 'utf8')))
    .update(lengthPrefixed(Buffer.from(canonicalMeta(item), 'utf8')))
    .update(Buffer.from(item.body))
    .digest('base64url');

export const encodeStoredItem = (item: ItemBody): Uint8Array => {
  const meta = Buffer.from(JSON.stringify({ ct: item.contentType, m: item.meta }), 'utf8');
  return Buffer.concat([lengthPrefixed(meta), Buffer.from(item.body)]);
};

export const decodeStoredItem = (bytes: Uint8Array): ItemBody => {
  const buffer = Buffer.from(bytes);
  const length = buffer.readUInt32BE(0);
  const meta = storedMetaSchema.parse(JSON.parse(buffer.subarray(4, 4 + length).toString('utf8')));
  return { contentType: meta.ct, meta: meta.m, body: new Uint8Array(buffer.subarray(4 + length)) };
};

export const sameItem = (left: ItemBody, right: ItemBody): boolean =>
  left.contentType === right.contentType && canonicalMeta(left) === canonicalMeta(right) && Buffer.from(left.body).equals(Buffer.from(right.body));
