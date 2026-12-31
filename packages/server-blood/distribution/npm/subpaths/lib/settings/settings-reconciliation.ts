import { isDeepStrictEqual } from 'node:util';
import { binding } from '../../native.js';
import { SettingsWriteConflict } from '../../settings-conflict.js';
import { flattenPreferences, instancePartOf, isProfileSettingsKey, legacySettingsDocumentOf, serializePreferencesDocument } from './settings-files.js';
import { isMessageSearchEnabled } from './settings-helpers.js';
import type * as API from '../../../contracts/lib/settings/settings-reconciliation.js';
import type { SettingsFileChange } from '../../../contracts/lib/settings/settings-file-state.js';
import type { PreferenceFields } from '../../../contracts/lib/settings/settings-files.js';
import type { SettingsDocument } from '../../../contracts/lib/settings/settings-helpers.js';
export type { SettingsChangeHandlers } from '../../../contracts/lib/settings/settings-reconciliation.js';

type Options = Parameters<typeof API.createExternalSettingsReconciler>[0];
type Rules = Pick<Options, 'sanitizeSettingsUpdate'> & { isProfileSettingsKey: typeof isProfileSettingsKey; isDeepStrictEqual: typeof isDeepStrictEqual };
const merge = binding<(rules: Rules, doc: SettingsDocument, fields: PreferenceFields, reported: PreferenceFields,
  settings: string[], preferences: string[], unreadable: boolean, now: number) => { fields: PreferenceFields; changed: boolean } | null>('settings.reconcile');
const pluginSetting = /^agent[A-Z]\w*ToolEnabled$/;
const pluginSettings = new Set(['fallbackModel', 'accountSwitchProviders', 'titleModelOverride', 'titleModelVariant']);

async function attempt(message: string, run: () => Promise<void> | void) {
  await Promise.resolve(run()).catch(error => { console.warn(message, error?.message ?? error); });
}

export const createRuntimeSettingsApplier: typeof API.createRuntimeSettingsApplier = handlers => async (before, after, keys) => {
  const changed = new Set(keys);
  if (keys.some(key => pluginSetting.test(key) || pluginSettings.has(key))) {
    await attempt('Failed to refresh the managed OpenCode config:', () => handlers.onManagedPluginSettingsChanged(after));
  }
  if (changed.has('messageSearchEnabled')) handlers.onMessageSearchEnabledChanged(isMessageSearchEnabled(after));
  if (changed.has('permissionDefaultMode') && after.permissionDefaultMode !== before.permissionDefaultMode) {
    handlers.onPermissionDefaultModeChanged(after.permissionDefaultMode);
  }
  if (changed.has('lastDirectory') && after.lastDirectory !== before.lastDirectory) handlers.onLastDirectoryChanged(after.lastDirectory);
  if (changed.has('outboundProxyUrl')) handlers.onOutboundProxyChanged(after.outboundProxyUrl);
  if (changed.has('projects') && !isDeepStrictEqual(after.projects, before.projects)) {
    await attempt('Failed to resolve project identities:', () => handlers.onProjectsChanged(after.projects));
  }
};

export const createExternalSettingsReconciler: typeof API.createExternalSettingsReconciler = options => {
  const { settingsFileState: state, writeJsonFileAtomic: write, applyRuntimeSettings, settingsFilePath, preferencesFilePath } = options;
  const rules = { sanitizeSettingsUpdate: options.sanitizeSettingsUpdate, isProfileSettingsKey, isDeepStrictEqual };
  const paused = () => new Error('External settings reconciliation paused while a settings file is unreadable');

  async function takeSnapshot({ source }: SettingsFileChange) {
    const settings = await state.readForWrite('settings');
    const preferences = await state.readForWrite('preferences');
    if (settings.status === 'failed') throw paused();
    const unreadable = preferences.status === 'failed';
    const doc = settings.document ?? {};
    const revisions = { settings: settings.revision ?? 0, preferences: preferences.revision ?? 0 };
    const changes: SettingsFileChange[] = [
      { source: 'settings', changedKeys: settings.status === 'ok' ? state.getPendingChangedKeys('settings') : [] },
      { source: 'preferences', changedKeys: preferences.status === 'ok' ? state.getPendingChangedKeys('preferences') : [] },
    ];
    const [own, profile] = changes.map(change => change.changedKeys);
    const before = state.readReported('preferences') ?? {};
    const merged = merge(rules, doc, structuredClone(preferences.document ?? {}), before, own ?? [], profile ?? [], unreadable, Date.now());
    if (!merged) throw paused();
    const settingsText = JSON.stringify(unreadable ? doc : legacySettingsDocumentOf(doc, merged.fields), null, 2);
    const preferencesText = serializePreferencesDocument(merged.fields);
    const mirrored = settingsText !== JSON.stringify(doc, null, 2);
    try {
      if (merged.changed) await write(preferencesFilePath, preferencesText, { acknowledge: false, expectedRevision: revisions.preferences });
      if (mirrored) await write(settingsFilePath, settingsText, { acknowledge: false, expectedRevision: revisions.settings });
    } catch (error) {
      if (state.getRevision('settings') !== revisions.settings || state.getRevision('preferences') !== revisions.preferences) return null;
      throw error;
    }
    const previous = { ...instancePartOf(state.readReported('settings') ?? {}), ...flattenPreferences(before) };
    const next = { ...instancePartOf(doc), ...flattenPreferences(merged.fields) };
    if (merged.changed) state.acknowledge(preferencesFilePath, preferencesText, { expectedRevision: revisions.preferences });
    if (mirrored) state.acknowledge(settingsFilePath, settingsText, { expectedRevision: revisions.settings });
    if (settings.status === 'ok') state.markReported('settings', settings.revision);
    if (preferences.status === 'ok') state.markReported('preferences', preferences.revision);
    const keys = [...new Set(changes.flatMap(change => change.changedKeys))];
    if (source === 'preferences') changes.reverse();
    return {
      changes: changes.filter(change => change.changedKeys.length > 0),
      apply: () => applyRuntimeSettings(previous, next, keys),
    };
  }

  return async change => {
    for (let tries = 0; tries < 3; tries++) {
      const taken = await takeSnapshot(change);
      if (taken) return taken;
    }
    throw new SettingsWriteConflict('Settings files kept changing during external reconciliation');
  };
};
