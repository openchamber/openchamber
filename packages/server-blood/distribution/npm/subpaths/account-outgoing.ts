import { createHash } from 'node:crypto';
import { toBase64Url, type CommitItem } from '@openchamber/account-core';
import type { SyncTransport } from '../contracts/lib/account-sync/contracts.js';
import type { ObjectCodec } from '../contracts/lib/account-sync/object-codec.js';

export async function upload(namespace: string, transport: SyncTransport, sealed: Awaited<ReturnType<ObjectCodec['seal']>>,
  deleted: boolean, limit: number): Promise<CommitItem> {
  const { envelope, oid, digest } = sealed;
  const item = { oid, deleted, size: envelope.length, digest };
  if (envelope.length <= limit) return { ...item, body: toBase64Url(envelope) };
  const hash = createHash('sha256').update(envelope).digest('base64url');
  const { blobId } = await transport.uploadBlob(namespace, envelope, hash);
  return { ...item, blobId };
}
