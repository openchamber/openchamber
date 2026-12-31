import { createHmac } from 'node:crypto';
import { jsonObjectSchema } from '@openchamber/account-core';
import { z } from 'zod';
import type { ItemBody } from '../../../contracts/lib/account-sync/contracts.js';

const metadata = z.object({ ct: z.string(), m: jsonObjectSchema });
function field(text: string) {
  const bytes = Buffer.from(text);
  const header = Buffer.alloc(4);
  header.writeUInt32BE(bytes.length);
  return Buffer.concat([header, bytes]);
}
export function hashItem(key: string, item: ItemBody) {
  const meta = Object.fromEntries(Object.keys(item.meta).sort().map(name => [name, item.meta[name]]));
  return createHmac('sha256', Buffer.from(key, 'base64url')).update(field(item.contentType))
    .update(field(JSON.stringify(meta))).update(Buffer.from(item.body)).digest('base64url');
}
export function encodeStoredItem(item: ItemBody) {
  return Buffer.concat([field(JSON.stringify({ ct: item.contentType, m: item.meta })), Buffer.from(item.body)]);
}
export function decodeStoredItem(bytes: Uint8Array) {
  const buffer = Buffer.from(bytes);
  const start = 4 + buffer.readUInt32BE();
  const { ct, m } = metadata.parse(JSON.parse(buffer.toString('utf8', 4, start)));
  return { contentType: ct, meta: m, body: Uint8Array.from(buffer.subarray(start)) };
}
