import { namespaceDataKey, objectIdKey, randomBytes, toBase64Url, fromBase64Url } from '@openchamber/account-core';

import type { KeyAccess } from '../contracts.js';

export type SharedKeyring = { keyspace: string; incarnation: string; idKey: string; keys: Record<string, string>; generation: number };

export const newSharedKeyring = (): SharedKeyring => ({
  keyspace: 'acct:user_sync_tests',
  incarnation: toBase64Url(randomBytes(16)),
  idKey: toBase64Url(randomBytes(32)),
  keys: { 1: toBase64Url(randomBytes(32)) },
  generation: 1,
});

export const rotateSharedKeyring = (keyring: SharedKeyring): void => {
  keyring.generation += 1;
  keyring.keys[String(keyring.generation)] = toBase64Url(randomBytes(32));
};

export const createTestKeys = (deviceId: string, shared: SharedKeyring): KeyAccess => {
  let generation = shared.generation;
  return {
    deviceId,
    keyspace: shared.keyspace,
    incarnation: shared.incarnation,
    currentGeneration: () => generation,
    async dataKey(namespace, wanted) {
      const key = shared.keys[String(wanted)];
      if (!key || wanted > generation) throw new Error(`No key for generation ${wanted}`);
      return namespaceDataKey(fromBase64Url(key), shared.keyspace, shared.incarnation, namespace);
    },
    objectIdKey: (namespace) => objectIdKey(fromBase64Url(shared.idKey), shared.keyspace, shared.incarnation, namespace),
    async refresh() {
      generation = shared.generation;
    },
  };
};
