import fs from 'node:fs';

import { fromBase64Url, namespaceDataKey, objectIdKey } from '@openchamber/account-core';
import { z } from 'zod';

import type { KeyAccess } from './contracts.js';

export const sharedKeyringSchema = z.object({
  keyspace: z.string(),
  incarnation: z.string(),
  idKey: z.string(),
  keys: z.record(z.string(), z.string()),
  generation: z.number().int().min(1),
});
export type SharedKeyring = z.infer<typeof sharedKeyringSchema>;

export const devSyncConfigSchema = z.object({
  url: z.string().url(),
  token: z.string().min(1),
  deviceId: z.string(),
  keyring: sharedKeyringSchema,
});
export type DevSyncConfig = z.infer<typeof devSyncConfigSchema>;

export const DEV_SYNC_CONFIG_ENV = 'OPENCHAMBER_ACCOUNT_SYNC_DEV_CONFIG';

export const readDevSyncConfig = (env: NodeJS.ProcessEnv = process.env): DevSyncConfig | null => {
  const file = (env[DEV_SYNC_CONFIG_ENV] ?? '').trim();
  if (!file) return null;
  return devSyncConfigSchema.parse(JSON.parse(fs.readFileSync(file, 'utf8')));
};

export const createKeyringKeyAccess = (deviceId: string, shared: SharedKeyring, reload: () => SharedKeyring = () => shared): KeyAccess => {
  let keyring = shared;
  return {
    deviceId,
    keyspace: shared.keyspace,
    incarnation: shared.incarnation,
    currentGeneration: () => keyring.generation,
    async dataKey(namespace, wanted) {
      const key = keyring.keys[String(wanted)];
      if (!key || wanted > keyring.generation) throw new Error(`No key for generation ${wanted}`);
      return namespaceDataKey(fromBase64Url(key), keyring.keyspace, keyring.incarnation, namespace);
    },
    objectIdKey: (namespace) => objectIdKey(fromBase64Url(keyring.idKey), keyring.keyspace, keyring.incarnation, namespace),
    async refresh() {
      keyring = reload();
    },
  };
};
