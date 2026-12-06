import fs from 'node:fs/promises';
import path from 'node:path';

import { jsonObjectSchema, mergeFields } from '@openchamber/account-core';

import type { ProfileUnits } from '../../settings/settings-profile-sync.js';
import { hasOnlyStartupProfileDefaults, isSyncableProfileKey } from '../../settings/settings-profile-sync.js';
import type { ApplyResult, SyncAdapter } from '../contracts.js';
import type { AccountSyncServices } from './services.js';
import { jsonItem, parseJsonItem } from './support.js';

export const PROFILE_NAMESPACE = 'profile';
export const PROFILE_KEY = 'preferences';
const SCOPE = 'global';

const unitKey = (unit: string) => unit.split('@')[0] ?? unit;

export const createProfileAdapter = (services: Pick<AccountSyncServices, 'settingsRuntime'>): SyncAdapter => {
  const { settingsRuntime } = services;
  const readItem = async () => {
    const { units, revision } = await settingsRuntime.readProfile();
    return { item: jsonItem(jsonObjectSchema.parse(units)), revision };
  };

  return {
    namespace: PROFILE_NAMESPACE,
    schemaVersion: 1,
    upload: { mode: 'debounce', ms: 2000 },
    keepBase: 'body',
    compress: true,
    pad: false,
    available: () => ({ ok: true }),
    scopeOf: () => SCOPE,
    titleOf: () => 'Profile settings',
    isFirstSyncDefault: (item) => hasOnlyStartupProfileDefaults(parseJsonItem(item, jsonObjectSchema)),
    async list() {
      const { units, revision } = await settingsRuntime.readProfile();
      const items = Object.keys(units).length > 0 ? [{ key: PROFILE_KEY, scope: SCOPE, fingerprint: revision }] : [];
      return { scopes: [{ id: SCOPE, complete: true }], items };
    },
    async read(key) {
      if (key !== PROFILE_KEY) throw new Error(`The profile has no item ${key}`);
      return readItem();
    },
    async apply(ops) {
      const results: ApplyResult[] = [];
      for (const op of ops) {
        if (op.key !== PROFILE_KEY) {
          results.push({ key: op.key, result: 'rejected', reason: 'The profile has a single item' });
          continue;
        }
        const units: ProfileUnits = op.type === 'delete' ? {} : parseJsonItem(op.item, jsonObjectSchema);
        const outcome = await settingsRuntime.importProfile(units, op.expectedRevision);
        if (outcome.result === 'applied') results.push({ key: op.key, result: 'applied', revision: outcome.revision });
        else if (outcome.result === 'rejected') results.push({ key: op.key, result: 'rejected', reason: 'This version cannot read a profile value' });
        else results.push({ key: op.key, result: 'changed' });
      }
      return results;
    },
    merge(input) {
      if (!input.local.item || !input.remote.item) return { type: 'take-remote' };
      const { merged } = mergeFields({
        base: input.base ? parseJsonItem(input.base, jsonObjectSchema) : null,
        local: { value: parseJsonItem(input.local.item, jsonObjectSchema), t: input.local.t, device: input.local.device },
        remote: { value: parseJsonItem(input.remote.item, jsonObjectSchema), t: input.remote.t, device: input.remote.device },
      });
      return { type: 'merged', item: jsonItem(merged) };
    },
    watch(markDirty) {
      return settingsRuntime.subscribeSettingsChanges((change) => {
        if (change.origin !== 'import' && change.changedKeys.some((key) => isSyncableProfileKey(unitKey(key)))) markDirty();
      });
    },
    async snapshot(dir) {
      const { units } = await settingsRuntime.readProfile();
      await fs.mkdir(dir, { recursive: true });
      await fs.writeFile(path.join(dir, 'profile.json'), JSON.stringify(units, null, 2), { mode: 0o600 });
    },
  };
};
