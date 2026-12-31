import { createHash } from 'node:crypto';
import {
  acceptObject, AccountCoreError, CUTOVER_CONTENT_TYPE, encodeCutover, envelopeDigest, fromBase64Url,
  namespaceDataKey, objectId, objectIdKey, openObject, parseCutover, RESERVED_KEYS, sealObject, toBase64Url,
  type Compression, type CutoverBuilder, type CutoverManifest,
} from '@openchamber/account-core';
import type { createHttpSyncTransport } from './transport.js';

type Transport = Pick<ReturnType<typeof createHttpSyncTransport>, 'overview' | 'snapshot' | 'downloadBlob' | 'uploadBlob'>;
type Source = { transport: Transport; compression: Compression; now?: () => number };

async function* snapshot(client: Transport, namespace: string, version: number) {
  let cursor: string | null = null;
  do {
    const page = await client.snapshot(namespace, version, cursor);
    for (const item of page.items) {
      const bytes = item.body === undefined ? await client.downloadBlob(item.blobId ?? '') : fromBase64Url(item.body);
      yield { oid: item.oid, bytes };
    }
    cursor = page.nextAfter;
  } while (cursor);
}

export function createCutoverBuilder({ transport, compression, now = Date.now }: Source): CutoverBuilder {
  return async ({ keyring, incarnation, keyspace, deviceId }) => {
    const entries: Awaited<ReturnType<CutoverBuilder>> = [];
    const { generation, keys } = keyring;
    const currentGeneration = generation - 1;
    for (const { namespace, version, items } of (await transport.overview()).namespaces) {
      if (!version && !items) continue;
      const scope = { keyspace, incarnation, namespace };
      const ids = await objectIdKey(keyring.idKey, keyspace, incarnation, namespace);
      const marker = await objectId(ids, RESERVED_KEYS.cutover);
      const keyFor = async (index: number) => {
        const key = keys.get(index);
        if (!key || index >= generation) throw new AccountCoreError('bad-ciphertext', `No key for generation ${index}`);
        return namespaceDataKey(key, keyspace, incarnation, namespace);
      };
      const candidates = [];
      let sequence = 0;
      let cutover: CutoverManifest | null = null;
      for await (const { oid, bytes } of snapshot(transport, namespace, version)) {
        const opened = await openObject({ envelope: bytes, address: { ...scope, oid }, keyFor, compression }).catch(error => {
          if (error instanceof AccountCoreError) return null;
          throw error;
        });
        if (!opened) continue;
        const derivedOid = await objectId(ids, opened.header.k);
        if (derivedOid !== oid) continue;
        if (oid !== marker) {
          candidates.push({ oid, derivedOid, q: opened.header.q, generation: opened.generation, digest: await envelopeDigest(bytes) });
          continue;
        }
        sequence = opened.header.q;
        const manifest = opened.generation === currentGeneration ? parseCutover(opened.body) : null;
        cutover = manifest?.generation === currentGeneration ? manifest : null;
      }
      const objects: CutoverManifest['objects'] = {};
      for (const item of candidates) {
        if (!cutover && item.generation < currentGeneration) {
          throw new AccountCoreError('not-in-cutover', `${namespace} has objects older than its last rotation and no cutover manifest`);
        }
        if (acceptObject(item, { currentGeneration, cutover, known: null }).accept) objects[item.oid] = [item.q, item.digest];
      }
      const next = keys.get(generation);
      if (!next) throw new AccountCoreError('invalid-input', 'The keyring misses the new key');
      const bytes = await sealObject({
        key: await namespaceDataKey(next, keyspace, incarnation, namespace), generation, address: { ...scope, oid: marker },
        header: { k: RESERVED_KEYS.cutover, s: 1, q: sequence + 1, t: now(), d: deviceId, del: false, ct: CUTOVER_CONTENT_TYPE, m: {} },
        body: encodeCutover({ v: 1, generation, objects }), compression, compress: 'auto', pad: false,
      });
      const content = bytes.length <= 16384
        ? { body: toBase64Url(bytes) }
        : { blobId: (await transport.uploadBlob(namespace, bytes, createHash('sha256').update(bytes).digest('base64url'))).blobId };
      entries.push({ namespace, baseVersion: version,
        cutover: { oid: marker, deleted: false, size: bytes.length, digest: await envelopeDigest(bytes), ...content } });
    }
    return entries;
  };
}
