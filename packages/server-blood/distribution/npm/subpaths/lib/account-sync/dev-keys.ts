import { readFileSync } from 'node:fs';
import { fromBase64Url, namespaceDataKey, objectIdKey } from '@openchamber/account-core';
import { z } from 'zod';

export const DEV_SYNC_CONFIG_ENV = 'OPENCHAMBER_ACCOUNT_SYNC_DEV_CONFIG';
export const sharedKeyringSchema = z.object({
  keyspace: z.string(), incarnation: z.string(), idKey: z.string(), keys: z.record(z.string(), z.string()),
  generation: z.number().int().min(1),
});
export const devSyncConfigSchema = z.object({
  url: z.string().url(), token: z.string().min(1), deviceId: z.string(), keyring: sharedKeyringSchema,
});
type Keyring = z.infer<typeof sharedKeyringSchema>;

export function readDevSyncConfig(env = process.env) {
  const file = env[DEV_SYNC_CONFIG_ENV]?.trim();
  return file ? devSyncConfigSchema.parse(JSON.parse(readFileSync(file, 'utf8'))) : null;
}

export function createKeyringKeyAccess(deviceId: string, initial: Keyring, reload = () => initial) {
  let current = initial;
  return {
    deviceId, keyspace: initial.keyspace, incarnation: initial.incarnation,
    currentGeneration: () => current.generation,
    async dataKey(namespace: string, generation: number) {
      const raw = current.keys[generation];
      if (!raw || generation > current.generation) throw new Error(`No key for generation ${generation}`);
      return namespaceDataKey(fromBase64Url(raw), current.keyspace, current.incarnation, namespace);
    },
    objectIdKey: (namespace: string) => objectIdKey(fromBase64Url(current.idKey), current.keyspace, current.incarnation, namespace),
    async refresh() { current = reload(); },
  };
}
