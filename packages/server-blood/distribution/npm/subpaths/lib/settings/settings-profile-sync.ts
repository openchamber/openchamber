import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { binding } from '../../native.js';
import { SettingsWriteConflict } from '../../settings-conflict.js';
import { DEFAULT_NOTIFICATION_SWITCHES, hasOnlyDefaultNotificationTemplates } from './notification-defaults.js';
import { flattenPreferences, instancePartOf, isProfileSettingsKey, legacySettingsDocumentOf, serializePreferencesDocument } from './settings-files.js';
import type * as API from '../../../contracts/lib/settings/settings-profile-sync.js';
import type { PreferenceFields } from '../../../contracts/lib/settings/settings-files.js';
export type { ProfileApplication, ProfileImportResult, ProfileUnits, ProfileValue, SettingsChange } from '../../../contracts/lib/settings/settings-profile-sync.js';

type Registry = Record<string, { scope: string; owner?: string; derived?: boolean; computed?: boolean; secret?: boolean }>;
const { fields }: { fields: Registry } = createRequire(import.meta.url)('./settings-registry.json');
export const MACHINE_BOUND_PROFILE_KEYS = new Set([
  'nativeNotificationsEnabled', 'messageStreamTransport', 'liveBrowserTabLimit', 'agentBrowserSharesLogins', 'customProviderLogos',
]);
const syncable = binding<(fields: Registry, local: Set<string>, key: string) => boolean>('profile.syncable');
const units = binding<(fields: Registry, local: Set<string>, source: PreferenceFields) => API.ProfileUnits>('profile.units');
const apply = binding<(fields: Registry, local: Set<string>, previous: PreferenceFields, values: API.ProfileUnits,
  now: number, serialize: typeof sorted) => API.ProfileApplication>('profile.apply');
const defaults = binding<(values: API.ProfileUnits, baseline: typeof initial, templates: typeof hasOnlyDefaultNotificationTemplates,
  serialize: typeof sorted) => boolean>('profile.defaults');
const initial = { lightThemeId: 'openchamber-light', darkThemeId: 'openchamber-dark', ...DEFAULT_NOTIFICATION_SWITCHES };

function sorted(value: unknown) {
  return JSON.stringify(value, (_key, child: unknown) => {
    if (!child || typeof child !== 'object' || Array.isArray(child) || Object.prototype.toString.call(child) !== '[object Object]') return child;
    return Object.fromEntries(Object.entries(child).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
  });
}
export const isSyncableProfileKey: typeof API.isSyncableProfileKey = key => syncable(fields, MACHINE_BOUND_PROFILE_KEYS, key);
export const profileUnitsOf: typeof API.profileUnitsOf = source => units(fields, MACHINE_BOUND_PROFILE_KEYS, source);
export const applyProfileUnits: typeof API.applyProfileUnits = (previous, values, now) =>
  apply(fields, MACHINE_BOUND_PROFILE_KEYS, previous, values, now, sorted);
export const hasOnlyStartupProfileDefaults: typeof API.hasOnlyStartupProfileDefaults = values =>
  defaults(values, initial, hasOnlyDefaultNotificationTemplates, sorted);
export const profileRevisionOf: typeof API.profileRevisionOf = values =>
  createHash('sha256').update(sorted(Object.fromEntries(Object.entries(values)))).digest('base64url');
export const changeOfSave: typeof API.changeOfSave = (changedKeys, client) => ({
  source: changedKeys.some(isProfileSettingsKey) ? 'preferences' : 'settings', changedKeys, origin: 'save', ...(client ? { client } : {}),
});

export const createProfileSync: typeof API.createProfileSync = deps => {
  const listeners = new Set<(change: API.SettingsChange) => void>();
  const notify = (change: API.SettingsChange) => {
    if (change.changedKeys.length) for (const listener of listeners) listener(change);
  };
  async function load() {
    const read = await deps.readPreferenceFields();
    if (read.status === 'failed') throw new Error('preferences.json cannot be read');
    const previous = read.status === 'ok' ? read.fields : {};
    return { previous, revision: read.revision ?? 0, present: profileUnitsOf(previous) };
  }
  async function save(values: API.ProfileUnits, expected: string | null) {
    const { present, previous, revision } = await load();
    if (expected === null ? Object.keys(present).length : expected !== profileRevisionOf(present)) return { result: 'changed' as const };
    const { fields: next, changedKeys } = applyProfileUnits(previous, values, Date.now());
    const current = await deps.settingsFileState.readForWrite('settings');
    const base = instancePartOf(current.document ?? {});
    if (changedKeys.length) {
      const settings = JSON.stringify(legacySettingsDocumentOf(base, next), null, 2);
      const preferences = serializePreferencesDocument(next);
      try {
        deps.settingsFileState.validate('settings', settings);
        deps.settingsFileState.validate('preferences', preferences);
      } catch {
        return { result: 'rejected' as const };
      }
      await deps.writeJsonFileAtomic(deps.settingsFilePath, settings, { expectedRevision: current.revision ?? 0 });
      await deps.writeJsonFileAtomic(deps.preferencesFilePath, preferences, { expectedRevision: revision });
    }
    return {
      result: 'applied' as const, revision: profileRevisionOf(profileUnitsOf(next)), changedKeys,
      before: { ...base, ...flattenPreferences(previous) }, after: { ...base, ...flattenPreferences(next) },
    };
  }
  return {
    notify,
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    async readProfile() {
      const { present } = await load();
      return { units: present, revision: profileRevisionOf(present) };
    },
    async importProfile(values, expected) {
      let saved;
      try {
        saved = await deps.enqueue(() => deps.exclusive.exclusiveSave(() => save(values, expected)));
      } catch (error) {
        if (error instanceof SettingsWriteConflict) return { result: 'changed' };
        throw error;
      }
      if (saved.result !== 'applied') return saved;
      if (saved.changedKeys.length) {
        await deps.applyRuntimeSettings(saved.before, saved.after, saved.changedKeys);
        notify({ source: 'preferences', changedKeys: saved.changedKeys, origin: 'import' });
      }
      return { result: saved.result, revision: saved.revision };
    },
  };
};
