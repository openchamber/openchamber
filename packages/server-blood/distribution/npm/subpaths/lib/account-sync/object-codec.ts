import { envelopeDigest, objectId, openObject, readEnvelopeInfo, sealObject } from '@openchamber/account-core';
import type { createObjectCodec as Factory } from '../../../contracts/lib/account-sync/object-codec.js';

export class UnknownGenerationError extends Error {
  constructor(generation: number) {
    super(`Object written under key generation ${generation}, which this device does not have yet`);
    this.name = 'UnknownGenerationError';
  }
}
export class KeyRefreshError extends Error {
  constructor(cause: Error) {
    super(`Account keys could not be refreshed: ${cause.message}`, { cause });
    this.name = 'KeyRefreshError';
  }
}

export const createObjectCodec: typeof Factory = (keys, compression) => {
  const cache = new Map<string, string>();
  const address = (namespace: string, oid: string) => ({ keyspace: keys.keyspace, incarnation: keys.incarnation, namespace, oid });
  async function oidFor(namespace: string, key: string) {
    const tag = `${namespace}\0${key}`;
    const hit = cache.get(tag);
    if (hit) return hit;
    const oid = await objectId(await keys.objectIdKey(namespace), key);
    cache.set(tag, oid);
    return oid;
  }
  async function load(namespace: string, generation: number) {
    if (generation > keys.currentGeneration()) {
      try { await keys.refresh(); } catch (error) {
        throw new KeyRefreshError(error instanceof Error ? error : new Error(String(error)));
      }
    }
    if (generation > keys.currentGeneration()) throw new UnknownGenerationError(generation);
    return keys.dataKey(namespace, generation);
  }
  return {
    oidFor,
    async seal(namespace, { header, body, pad, compress }) {
      const generation = keys.currentGeneration();
      const oid = await oidFor(namespace, header.k);
      const envelope = await sealObject({
        key: await keys.dataKey(namespace, generation), generation, address: address(namespace, oid),
        header, body, pad, compress: compress && !pad ? 'auto' : 'never', compression,
      });
      return { oid, envelope, digest: await envelopeDigest(envelope), generation };
    },
    async open(namespace, oid, envelope) {
      const { generation } = readEnvelopeInfo(envelope);
      const { header, body } = await openObject({
        address: address(namespace, oid), envelope, compression, keyFor: version => load(namespace, version),
      });
      const item = header.del ? null : { body, contentType: header.ct, meta: header.m };
      return { header, item, generation, digest: await envelopeDigest(envelope), derivedOid: await oidFor(namespace, header.k) };
    },
  };
};
