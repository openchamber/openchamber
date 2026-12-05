import { createHash } from 'node:crypto';

import {
  AccountCoreError,
  CUTOVER_CONTENT_TYPE,
  encodeCutover,
  envelopeDigest,
  fromBase64Url,
  namespaceDataKey,
  objectId,
  objectIdKey,
  openObject,
  parseCutover,
  type CutoverManifest,
  RESERVED_KEYS,
  sealObject,
  toBase64Url,
  type Compression,
  type SyncItem,
} from '@openchamber/account-core';

import type { CutoverBuilder } from '../account-keys/ceremonies.js';
import type { SyncTransport } from './contracts.js';
import { LIMITS } from './push.js';

const envelopeOf = (transport: SyncTransport, item: SyncItem): Promise<Uint8Array> =>
  item.body !== undefined ? Promise.resolve(fromBase64Url(item.body)) : transport.downloadBlob(item.blobId ?? '');

export const createCutoverBuilder = ({ transport, compression, now = Date.now }: {
  transport: SyncTransport;
  compression: Compression;
  now?: () => number;
}): CutoverBuilder => async (input) => {
  const { keyspace, incarnation, keyring } = input;
  const generation = keyring.generation;
  const keyOf = (namespace: string) => async (wanted: number) => {
    const key = keyring.keys.get(wanted);
    if (!key || wanted >= generation) throw new AccountCoreError('bad-ciphertext', `No key for generation ${wanted}`);
    return namespaceDataKey(key, keyspace, incarnation, namespace);
  };
  const overview = await transport.overview();
  const entries: Awaited<ReturnType<CutoverBuilder>> = [];
  for (const { namespace, version, items } of overview.namespaces) {
    if (version === 0 && items === 0) continue;
    const idKey = await objectIdKey(keyring.idKey, keyspace, incarnation, namespace);
    const cutoverOid = await objectId(idKey, RESERVED_KEYS.cutover);
    const previousGeneration = generation - 1;
    const opened: { oid: string; q: number; digest: string; generation: number }[] = [];
    let previousQ = 0;
    let previousManifest: CutoverManifest | null = null;
    let after: string | null = null;
    do {
      const page = await transport.snapshot(namespace, version, after);
      for (const item of page.items) {
        const envelope = await envelopeOf(transport, item);
        let result;
        try {
          result = await openObject({ envelope, address: { keyspace, incarnation, namespace, oid: item.oid }, keyFor: keyOf(namespace), compression });
        } catch (error) {
          if (error instanceof AccountCoreError) continue;
          throw error;
        }
        if (await objectId(idKey, result.header.k) !== item.oid) continue;
        if (item.oid === cutoverOid) {
          const manifest = result.generation === previousGeneration ? parseCutover(result.body) : null;
          previousQ = result.header.q;
          previousManifest = manifest && manifest.generation === previousGeneration ? manifest : null;
          continue;
        }
        opened.push({ oid: item.oid, q: result.header.q, digest: await envelopeDigest(envelope), generation: result.generation });
      }
      after = page.nextAfter;
    } while (after);
    const objects: Record<string, [number, string]> = {};
    for (const object of opened) {
      if (object.generation < previousGeneration) {
        if (!previousManifest) throw new AccountCoreError('not-in-cutover', `${namespace} has objects older than its last rotation and no cutover manifest`);
        const listed = previousManifest.objects[object.oid];
        if (!listed || listed[0] !== object.q || listed[1] !== object.digest) continue;
      }
      objects[object.oid] = [object.q, object.digest];
    }

    const key = keyring.keys.get(generation);
    if (!key) throw new AccountCoreError('invalid-input', 'The keyring misses the new key');
    const envelope = await sealObject({
      key: await namespaceDataKey(key, keyspace, incarnation, namespace),
      generation,
      address: { keyspace, incarnation, namespace, oid: cutoverOid },
      header: { k: RESERVED_KEYS.cutover, s: 1, q: previousQ + 1, t: now(), d: input.deviceId, del: false, ct: CUTOVER_CONTENT_TYPE, m: {} },
      body: encodeCutover({ v: 1, generation, objects }),
      compress: 'auto',
      pad: false,
      compression,
    });
    const base = { oid: cutoverOid, deleted: false as const, size: envelope.length, digest: await envelopeDigest(envelope) };
    if (envelope.length > LIMITS.inlineBytes) {
      const { blobId } = await transport.uploadBlob(namespace, envelope, createHash('sha256').update(envelope).digest('base64url'));
      entries.push({ namespace, baseVersion: version, cutover: { ...base, blobId } });
    } else {
      entries.push({ namespace, baseVersion: version, cutover: { ...base, body: toBase64Url(envelope) } });
    }
  }
  return entries;
};
