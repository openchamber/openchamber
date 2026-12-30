import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';

import type { SettingsDocument } from './settings-helpers.js';
import {
  flattenPreferences,
  instancePartOf,
  isProfileSettingsKey,
  legacySettingsDocumentOf,
  serializePreferencesDocument,
  type PreferenceField,
  type PreferenceFields,
  type PreferenceReadResult,
  type SettingsSurface,
} from './settings-files.js';
import { SettingsWriteConflict, type SettingsFileChange } from './settings-file-state.js';
import { DEFAULT_NOTIFICATION_INBOX_FILTER, DEFAULT_NOTIFICATION_SWITCHES, hasOnlyDefaultNotificationTemplates } from './notification-defaults.js';

const registry: { fields: Record<string, { perSurface?: boolean; derived?: boolean; computed?: boolean; secret?: boolean; owner?: string }> } =
  createRequire(import.meta.url)('./settings-registry.json');

export const MACHINE_BOUND_PROFILE_KEYS = new Set([
  'nativeNotificationsEnabled', 'messageStreamTransport', 'liveBrowserTabLimit', 'agentBrowserSharesLogins', 'customProviderLogos',
]);

const SURFACES: SettingsSurface[] = ['web', 'desktop', 'vscode', 'mobile'];
const SURFACE_SEPARATOR = '@';

export type ProfileValue = SettingsDocument[string];
export type ProfileUnits = Record<string, ProfileValue>;
export type SettingsChange = SettingsFileChange & { origin: 'save' | 'import' | 'external'; client?: string };

export const isSyncableProfileKey = (key: string): boolean => {
  const field = registry.fields[key];
  return isProfileSettingsKey(key) && !!field && !field.derived && !field.computed && !field.secret
    && field.owner !== 'desktop-shell' && !MACHINE_BOUND_PROFILE_KEYS.has(key);
};

type ProfileUnitKey = { key: string; surface: SettingsSurface | null };
export type ProfileApplication = { fields: PreferenceFields; changedKeys: string[] };

const keyOfUnit = (unit: string): ProfileUnitKey => {
  const index = unit.lastIndexOf(SURFACE_SEPARATOR);
  if (index === -1) return { key: unit, surface: null };
  const surface = SURFACES.find((candidate) => candidate === unit.slice(index + 1)) ?? null;
  return surface ? { key: unit.slice(0, index), surface } : { key: unit, surface: null };
};

export const profileUnitsOf = (fields: PreferenceFields): ProfileUnits => {
  const units: ProfileUnits = Object.create(null);
  for (const key of Object.keys(fields).sort()) {
    const field = fields[key];
    if (!field || !isSyncableProfileKey(key)) continue;
    if ('value' in field && field.value !== undefined) units[key] = field.value;
    for (const surface of SURFACES) {
      const own = field.surfaces?.[surface];
      if (own && own.value !== undefined) units[`${key}${SURFACE_SEPARATOR}${surface}`] = own.value;
    }
  }
  return units;
};

const sortedText = (value: ProfileValue): string => JSON.stringify(value, (_key, child: ProfileValue) => {
  if (child === null || child === undefined || Array.isArray(child) || Object.prototype.toString.call(child) !== '[object Object]') return child;
  return Object.fromEntries(Object.entries(child).sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0)));
});

export const profileRevisionOf = (units: ProfileUnits): string =>
  createHash('sha256').update(sortedText(Object.fromEntries(Object.entries(units).sort(([left], [right]) => (left < right ? -1 : 1))))).digest('base64url');

const startupProfileDefaults = {
  lightThemeId: 'openchamber-light',
  darkThemeId: 'openchamber-dark',
  notificationSoundEnabled: true,
  notificationInboxEnabled: true,
  notificationInboxFilter: DEFAULT_NOTIFICATION_INBOX_FILTER,
  ...DEFAULT_NOTIFICATION_SWITCHES,
} satisfies ProfileUnits;

const startupDefaultTexts = new Map(Object.entries(startupProfileDefaults).map(([key, value]) => [key, sortedText(value)]));

export const hasOnlyStartupProfileDefaults = (units: ProfileUnits): boolean =>
  Object.entries(units).every(([key, value]) => key === 'notificationTemplates'
    ? hasOnlyDefaultNotificationTemplates(value)
    : startupDefaultTexts.has(key) && startupDefaultTexts.get(key) === sortedText(value));

export const applyProfileUnits = (previous: PreferenceFields, units: ProfileUnits, now: number): ProfileApplication => {
  const fields: PreferenceFields = {};
  const changed = new Set<string>();
  for (const [key, field] of Object.entries(previous)) {
    if (!isSyncableProfileKey(key)) fields[key] = field;
  }
  const keys = new Set([...Object.keys(previous).filter(isSyncableProfileKey), ...Object.keys(units).map((unit) => keyOfUnit(unit).key)]);
  for (const key of keys) {
    if (!isSyncableProfileKey(key)) continue;
    const before = previous[key];
    const next: PreferenceField = { updatedAt: before?.updatedAt ?? now };
    if (Object.hasOwn(units, key)) {
      next.value = units[key];
      if (!before || !('value' in before) || sortedText(before.value) !== sortedText(units[key])) {
        next.updatedAt = now;
        changed.add(key);
      }
    } else if (before && 'value' in before) {
      changed.add(key);
    }
    for (const surface of SURFACES) {
      const unit = `${key}${SURFACE_SEPARATOR}${surface}`;
      const own = before?.surfaces?.[surface];
      if (Object.hasOwn(units, unit)) {
        const value = units[unit];
        const same = own && sortedText(own.value) === sortedText(value);
        next.surfaces = { ...next.surfaces, [surface]: same && own ? own : { value, updatedAt: now } };
        if (!same) changed.add(key);
      } else if (own) {
        changed.add(key);
      }
    }
    if ('value' in next || next.surfaces) fields[key] = next;
  }
  return { fields, changedKeys: [...changed].sort() };
};

type ProfileSyncDependencies = {
  enqueue: <Result>(task: () => Promise<Result>) => Promise<Result>;
  exclusive: { exclusiveSave: <Result>(save: (attempt: number) => Promise<Result>) => Promise<Result> };
  settingsFileState: {
    readForWrite: (source: 'settings') => Promise<{ document?: SettingsDocument | undefined; revision?: number | undefined }>;
    validate: (source: 'settings' | 'preferences', text: string) => void;
  };
  readPreferenceFields: () => Promise<PreferenceReadResult>;
  writeJsonFileAtomic: (filePath: string, text: string, options: { expectedRevision: number }) => Promise<void>;
  settingsFilePath: string;
  preferencesFilePath: string;
  applyRuntimeSettings: (before: SettingsDocument, after: SettingsDocument, changedKeys: string[]) => Promise<void> | void;
};

export type ProfileImportResult = { result: 'applied'; revision: string } | { result: 'changed' } | { result: 'rejected' };

export const createProfileSync = (deps: ProfileSyncDependencies) => {
  const listeners = new Set<(change: SettingsChange) => void>();
  const notify = (change: SettingsChange) => {
    if (change.changedKeys.length === 0) return;
    for (const listener of listeners) listener(change);
  };

  const readProfile = async (): Promise<{ units: ProfileUnits; revision: string }> => {
    const current = await deps.readPreferenceFields();
    if (current.status === 'failed') throw new Error('preferences.json cannot be read');
    const units = profileUnitsOf(current.status === 'ok' ? current.fields : {});
    return { units, revision: profileRevisionOf(units) };
  };

  const importProfile = async (units: ProfileUnits, expectedRevision: string | null): Promise<ProfileImportResult> => {
    let outcome: (ProfileImportResult & { before?: SettingsDocument; after?: SettingsDocument; changedKeys?: string[] }) | null = null;
    try {
      outcome = await deps.enqueue(() => deps.exclusive.exclusiveSave(async () => {
        const current = await deps.readPreferenceFields();
        if (current.status === 'failed') throw new Error('preferences.json cannot be read');
        const previous = current.status === 'ok' ? current.fields : {};
        const present = profileUnitsOf(previous);
        if (expectedRevision === null ? Object.keys(present).length > 0 : profileRevisionOf(present) !== expectedRevision) return { result: 'changed' as const };
        const { fields, changedKeys } = applyProfileUnits(previous, units, Date.now());
        const instance = await deps.settingsFileState.readForWrite('settings');
        const instanceDocument = instancePartOf(instance.document ?? {});
        if (changedKeys.length > 0) {
          const legacyText = JSON.stringify(legacySettingsDocumentOf(instanceDocument, fields), null, 2);
          const preferencesText = serializePreferencesDocument(fields);
          try {
            deps.settingsFileState.validate('settings', legacyText);
            deps.settingsFileState.validate('preferences', preferencesText);
          } catch {
            return { result: 'rejected' as const };
          }
          await deps.writeJsonFileAtomic(deps.settingsFilePath, legacyText, { expectedRevision: instance.revision ?? 0 });
          await deps.writeJsonFileAtomic(deps.preferencesFilePath, preferencesText, { expectedRevision: current.revision ?? 0 });
        }
        return {
          result: 'applied' as const,
          revision: profileRevisionOf(profileUnitsOf(fields)),
          before: { ...instanceDocument, ...flattenPreferences(previous) },
          after: { ...instanceDocument, ...flattenPreferences(fields) },
          changedKeys,
        };
      }));
    } catch (error) {
      if (error instanceof SettingsWriteConflict) return { result: 'changed' };
      throw error;
    }
    if (outcome.result === 'applied' && outcome.before && outcome.after && outcome.changedKeys?.length) {
      await deps.applyRuntimeSettings(outcome.before, outcome.after, outcome.changedKeys);
      notify({ source: 'preferences', changedKeys: outcome.changedKeys, origin: 'import' });
    }
    if (outcome.result === 'applied') return { result: 'applied', revision: outcome.revision };
    return { result: outcome.result };
  };

  return {
    readProfile,
    importProfile,
    notify,
    subscribe(listener: (change: SettingsChange) => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
};

export const changeOfSave = (changedKeys: string[], client: string | null): SettingsChange => {
  const change: SettingsChange = { source: changedKeys.some((key) => isProfileSettingsKey(key)) ? 'preferences' : 'settings', changedKeys, origin: 'save' };
  if (client) change.client = client;
  return change;
};
