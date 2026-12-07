import { randomBytes, toBase64Url } from '@openchamber/account-core';

import type { KeyAccess } from '../contracts.js';
import { createKeyringKeyAccess, type SharedKeyring } from '../dev-keys.js';

export type { SharedKeyring } from '../dev-keys.js';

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

export const createTestKeys = (deviceId: string, shared: SharedKeyring): KeyAccess =>
  createKeyringKeyAccess(deviceId, shared, () => shared);
