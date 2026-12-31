import fs from 'node:fs/promises';
import path from 'node:path';
import { jsonObjectSchema } from '@openchamber/account-core';
import { binding } from '../../../native.js';
import { hasOnlyStartupProfileDefaults, isSyncableProfileKey } from '../../settings/settings-profile-sync.js';
import { knowledgeDefaults, mergeRecords } from './knowledge-support.js';
import { jsonItem, parseJsonItem } from './support.js';
import type { createProfileAdapter as Factory } from '../../../../contracts/lib/account-sync/adapters/profile.js';
import type { ApplyOp, ApplyResult, ItemBody } from '../../../../contracts/lib/account-sync/contracts.js';
import type { ProfileImportResult, SettingsChange } from '../../../../contracts/lib/settings/settings-profile-sync.js';

export const PROFILE_NAMESPACE = 'profile';
export const PROFILE_KEY = 'preferences';
const parse = (item: ItemBody) => parseJsonItem(item, jsonObjectSchema);
const changed = binding<(event: SettingsChange, check: typeof isSyncableProfileKey) => boolean>('account.profileChange');
const result = binding<{
  (op: ApplyOp): ApplyResult | undefined;
  (op: ApplyOp, outcome: ProfileImportResult): ApplyResult;
}>('account.profileResult');
export const createProfileAdapter: typeof Factory = ({ settingsRuntime: runtime }) => ({
  ...knowledgeDefaults, namespace: PROFILE_NAMESPACE, upload: { mode: 'debounce', ms: 2000 },
  scopeOf: () => 'global', titleOf: () => 'Profile settings',
  isFirstSyncDefault: item => hasOnlyStartupProfileDefaults(parse(item)),
  async list() {
    const { units, revision } = await runtime.readProfile();
    const item = { key: PROFILE_KEY, scope: 'global', fingerprint: revision };
    return { scopes: [{ id: 'global', complete: true }], items: Object.keys(units).length ? [item] : [] };
  },
  async read(key) {
    if (key !== PROFILE_KEY) throw new Error(`The profile has no item ${key}`);
    const { units, revision } = await runtime.readProfile();
    return { item: jsonItem(jsonObjectSchema.parse(units)), revision };
  },
  async apply(ops) {
    const results: ApplyResult[] = [];
    for (const op of ops) {
      results.push(result(op) ?? result(op, await runtime.importProfile(op.type === 'put' ? parse(op.item) : {}, op.expectedRevision)));
    }
    return results;
  },
  merge(input) {
    const value = mergeRecords(input, parse);
    return value ? { type: 'merged', item: jsonItem(value) } : { type: 'take-remote' };
  },
  watch: notify => runtime.subscribeSettingsChanges(event => { if (changed(event, isSyncableProfileKey)) notify(); }),
  async snapshot(dir) {
    const { units } = await runtime.readProfile();
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, 'profile.json'), JSON.stringify(units, null, 2), { mode: 0o600 });
  },
});
