import {
  envelopeDigest,
  objectId,
  openObject,
  readEnvelopeInfo,
  sealObject,
  type Compression,
  type ObjectHeader,
} from '@openchamber/account-core';

import type { ItemBody, KeyAccess } from './contracts.js';

export type OpenedRemote = { header: ObjectHeader; item: ItemBody | null; generation: number; digest: string };

export class UnknownGenerationError extends Error {
  readonly generation: number;

  constructor(generation: number) {
    super(`Object written under key generation ${generation}, which this device does not have yet`);
    this.name = 'UnknownGenerationError';
    this.generation = generation;
  }
}

export class KeyRefreshError extends Error {
  constructor(cause: Error) {
    super(`Account keys could not be refreshed: ${cause.message}`, { cause });
    this.name = 'KeyRefreshError';
  }
}

export type ObjectCodec = ReturnType<typeof createObjectCodec>;

export const createObjectCodec = (keys: KeyAccess, compression: Compression) => {
  const oidCache = new Map<string, string>();
  const address = (namespace: string, oid: string) => ({ keyspace: keys.keyspace, incarnation: keys.incarnation, namespace, oid });

  const oidFor = async (namespace: string, key: string): Promise<string> => {
    const cacheKey = `${namespace}\u0000${key}`;
    const cached = oidCache.get(cacheKey);
    if (cached) return cached;
    const oid = await objectId(await keys.objectIdKey(namespace), key);
    oidCache.set(cacheKey, oid);
    return oid;
  };

  const keyFor = (namespace: string) => async (generation: number): Promise<CryptoKey> => {
    if (generation > keys.currentGeneration()) {
      try {
        await keys.refresh();
      } catch (error) {
        throw new KeyRefreshError(error instanceof Error ? error : new Error(String(error)));
      }
    }
    if (generation > keys.currentGeneration()) throw new UnknownGenerationError(generation);
    return keys.dataKey(namespace, generation);
  };

  return {
    oidFor,
    async seal(namespace: string, input: { header: ObjectHeader; body: Uint8Array; compress: boolean; pad: boolean }) {
      const generation = keys.currentGeneration();
      const oid = await oidFor(namespace, input.header.k);
      const envelope = await sealObject({
        key: await keys.dataKey(namespace, generation), generation, address: address(namespace, oid), header: input.header, body: input.body,
        compress: input.compress && !input.pad ? 'auto' : 'never', pad: input.pad, compression,
      });
      return { oid, envelope, digest: await envelopeDigest(envelope), generation };
    },
    async open(namespace: string, oid: string, envelope: Uint8Array): Promise<OpenedRemote & { derivedOid: string }> {
      const { generation } = readEnvelopeInfo(envelope);
      const opened = await openObject({ envelope, address: address(namespace, oid), keyFor: keyFor(namespace), compression });
      const item = opened.header.del ? null : { body: opened.body, contentType: opened.header.ct, meta: opened.header.m };
      return { header: opened.header, item, generation, digest: await envelopeDigest(envelope), derivedOid: await oidFor(namespace, opened.header.k) };
    },
  };
};
