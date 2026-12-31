import { isDeepStrictEqual } from 'node:util';
import { binding } from '../../native.js';
import { SettingsWriteConflict } from '../../settings-conflict.js';
import { createProjectFiles } from '../../settings-project-files.js';
import { directoryReachability } from '../directory-reachability/index.js';
import { createProjectIdFromPath } from '../projects/project-id.js';
import { isMissingFileError } from '../shared/file-errors.js';
import { parseJsonFileText } from '../shared/json-values.js';
import { isString, isRecord } from '../shared/object-guards.js';
import { DEFAULT_NOTIFICATION_SWITCHES, EMPTY_NOTIFICATION_TEMPLATES } from './notification-defaults.js';
import { createProjectValidation } from './project-validation.js';
import { markChangesViewPick } from './settings-changes-view.js';
import { migrateSettingsDocument, migrateSettingsRemoveApprovedDirectories } from './settings-document-migrations.js';
import { createExclusiveSettingsSave } from './settings-exclusive-save.js';
import { createSettingsFileReplace } from './settings-file-replace.js';
import { createSettingsFileState } from './settings-file-state.js';
import {
  buildPreferencesFields, flattenPreferences, instancePartOf, isDeviceSettingsKey, isProfileSettingsKey, legacySettingsDocumentOf,
  normalizeSettingsSurface, preferencesFilePathFor, profilePartOf, seedPreferencesFrom, serializePreferencesDocument,
} from './settings-files.js';
import { backupHiddenLegacyProfile } from './settings-legacy-profile-backup.js';
import { withSettingsRecoveryLock } from './settings-lock.js';
import { createMigratedSettingsReader } from './settings-migrated-reader.js';
import { changeOfSave, createProfileSync } from './settings-profile-sync.js';
import { projectMembershipPaths, readProjectMembershipChanges } from './settings-projects.js';
import { publishSettingsFile } from './settings-publication.js';
import { createRuntimeSettingsApplier } from './settings-reconciliation.js';
import { createSessionProjectRegistrar } from './settings-session-project.js';
import { cleanupOrphanedSettingsTempFiles } from './settings-temp-cleanup.js';
import type * as API from '../../../contracts/lib/settings/settings-runtime.js';
import type { SettingsFileChange } from '../../../contracts/lib/settings/settings-file-state.js';
import type { PreferenceReadResult } from '../../../contracts/lib/settings/settings-files.js';
import type { SettingsDocument } from '../../../contracts/lib/settings/settings-helpers.js';
import type { SettingsProject } from '../../../contracts/lib/settings/settings-normalization-runtime.js';
export type { SettingsReadOptions, SettingsRuntimeDependencies, SettingsWriteOptions } from '../../../contracts/lib/settings/settings-runtime.js';
export { readPersistedLocale } from './locale.js';

type Step = { settings: SettingsDocument; changed: boolean };
type Upgrade = API.SettingsRuntimeDependencies & { notificationSwitches: typeof DEFAULT_NOTIFICATION_SWITCHES; notificationTemplates: typeof EMPTY_NOTIFICATION_TEMPLATES };
type Test = (key: string) => boolean;
type Token = Parameters<API.SettingsRuntimeDependencies['upsertManagedRemoteTunnelToken']>[0];
const upgrade = binding<(deps: Upgrade, doc: SettingsDocument) => Step>('settings.upgrade');
const adoptProject = binding<(deps: Upgrade, doc: SettingsDocument, project: SettingsProject | null) => Step>('settings.legacyProject');
const refuse = binding<(changes: SettingsDocument, device: Test, profile: Test, unreadable: boolean) => string[]>('settings.refuse');
const withActiveProject = binding<(doc: SettingsDocument) => SettingsDocument>('settings.active');
const tunnelTokens = binding<(doc: SettingsDocument, tokens: Record<string, string>) => Token[]>('settings.tunnelTokens');

export const createSettingsRuntime: typeof API.createSettingsRuntime = deps => {
  const { fsPromises, path, SETTINGS_FILE_PATH: settingsFilePath, sanitizeProjects, sanitizeSettingsUpdate, refreshCanonicalPaths = async () => {} } = deps;
  const preferencesFilePath = preferencesFilePathFor(settingsFilePath, path);
  const root = path.dirname(settingsFilePath);
  const files = createSettingsFileState({ fsPromises, path, settingsFilePath, preferencesFilePath, sanitizeSettingsUpdate });
  const { replaceFile, flushToDisk } = createSettingsFileReplace(fsPromises);
  const stabilizeIds = createProjectFiles({ fsPromises, path, crypto: deps.crypto, sanitizeProjects, root });
  const validateProjects = createProjectValidation(fsPromises);
  const upgradeDeps = { ...deps, notificationSwitches: DEFAULT_NOTIFICATION_SWITCHES, notificationTemplates: EMPTY_NOTIFICATION_TEMPLATES };
  let profileUnavailable = false;

  async function readPreferenceFields(): Promise<PreferenceReadResult> {
    const { status, document, revision, missing } = await files.readForWrite('preferences');
    if (status === 'missing') return { status };
    return status === 'failed' ? { status, fields: document } : { status, fields: document, revision, missing };
  }

  async function readWithStatus({ surface = null }: API.SettingsReadOptions = {}, seeding = false): Promise<{ settings: SettingsDocument; profileUnreadable: boolean }> {
    const instance = (await files.read('settings')).document ?? {};
    const profile = await readPreferenceFields();
    profileUnavailable = profile.status === 'failed';
    if (profile.status !== 'missing') {
      const base = profile.fields ? instancePartOf(instance) : instance;
      return { profileUnreadable: profileUnavailable, settings: { ...base, ...flattenPreferences(profile.fields ?? {}, normalizeSettingsSurface(surface)) } };
    }
    try {
      if (!files.isUnreadable('settings')) {
        if (!seeding) return await withSettingsRecoveryLock(settingsFilePath, () => readWithStatus({ surface }, true));
        await publish(preferencesFilePath, serializePreferencesDocument(seedPreferencesFrom(instance, Date.now())), { expectedRevision: profile.revision ?? 0 });
      }
    } catch (error) {
      console.warn('Failed to seed preferences file:', error);
    }
    return { profileUnreadable: false, settings: instance };
  }
  const readSettingsFromDisk = async (options?: API.SettingsReadOptions) => (await readWithStatus(options)).settings;

  async function readSettingsFromDiskStrict(): Promise<SettingsDocument> {
    let text;
    try {
      text = await fsPromises.readFile(settingsFilePath, 'utf8');
    } catch (error) {
      if (isMissingFileError(error)) return {};
      throw error;
    }
    const doc = parseJsonFileText(text);
    if (!isRecord(doc)) throw new Error('Settings file is malformed (non-object payload)');
    return doc;
  }

  async function publish(file: string, text: string, { acknowledge = true, expectedRevision }: { acknowledge?: boolean; expectedRevision?: number } = {}) {
    const source = file === settingsFilePath ? 'settings' : 'preferences';
    const name = path.basename(file);
    if ((await files.readForWrite(source)).status === 'failed') throw new SettingsWriteConflict(`Cannot replace unreadable ${name}`);
    if (acknowledge && files.hasUnreportedChanges(source)) {
      throw new SettingsWriteConflict(`Cannot replace an external ${name} update before reconciliation`);
    }
    const revision = expectedRevision ?? files.getRevision(source);
    if (files.getRevision(source) !== revision) throw new SettingsWriteConflict(`${name} changed before publication`);
    if (source === 'settings') {
      await backupHiddenLegacyProfile({ fsPromises, path, settingsFilePath, settingsFileState: files, replaceFile, flushToDisk }, text);
    }
    try {
      await publishSettingsFile(file, text, {
        fsPromises, replaceFile,
        async beforeReplace() {
          const { status } = await files.readForWrite(source);
          if (status === 'failed' || files.getRevision(source) !== revision) throw new SettingsWriteConflict(`${name} changed during publication`);
        },
        afterReplace: acknowledge ? () => files.acknowledge(file, text, { expectedRevision: revision }) : undefined,
      });
    } catch (error) {
      console.warn(`Failed to write ${name}:`, error);
      throw error;
    }
  }

  async function writeSettings(doc: SettingsDocument, { surface = null, changedKeys = null, profileUnreadable = profileUnavailable }: API.SettingsWriteOptions = {}) {
    const instance = await files.readForWrite('settings');
    const profile: PreferenceReadResult = profileUnreadable ? { status: 'failed' } : await readPreferenceFields();
    if (files.hasUnreportedChanges('settings') || (profile.status === 'ok' && files.hasUnreportedChanges('preferences'))) {
      throw new SettingsWriteConflict('Cannot replace external settings updates before reconciliation');
    }
    if (profile.status === 'failed') {
      if (!profileUnreadable) throw new SettingsWriteConflict('Cannot replace unreadable preferences.json');
      const known = (await files.read('preferences')).document;
      const kept = known ? flattenPreferences(known) : profilePartOf((await files.read('settings')).document ?? {});
      return publish(settingsFilePath, JSON.stringify({ ...instancePartOf(doc), ...kept }, null, 2));
    }
    const before = profile.status === 'ok' ? profile.fields : {};
    const fields = buildPreferencesFields(before, doc, Date.now(), { surface: normalizeSettingsSurface(surface), changedKeys });
    await publish(settingsFilePath, JSON.stringify(legacySettingsDocumentOf(doc, fields), null, 2), { expectedRevision: instance.revision ?? 0 });
    if (profile.status === 'ok' && !profile.missing && isDeepStrictEqual(fields, before)) return;
    await publish(preferencesFilePath, serializePreferencesDocument(fields), { expectedRevision: profile.revision ?? 0 });
    if ((await files.read('settings')).status !== 'ok' || files.hasUnreportedChanges('settings')) {
      throw new SettingsWriteConflict('settings.json changed during publication');
    }
  }

  async function isChatDirectory(directory: string) {
    const roots = (deps.chatRoots ?? []).filter(Boolean).map(folder => path.resolve(folder));
    const inside = (file: string, folder: string) => {
      const route = path.relative(folder, file);
      return !route.startsWith('..') && !path.isAbsolute(route);
    };
    if (roots.some(folder => inside(directory, folder))) return true;
    const real = await fsPromises.realpath(directory);
    const folders = await Promise.all(roots.map(folder => fsPromises.realpath(folder).catch(() => null)));
    return folders.some(folder => folder && inside(real, folder));
  }

  async function findLegacyProject(doc: SettingsDocument): Promise<SettingsProject | null> {
    const last = isString(doc.lastDirectory) ? doc.lastDirectory.trim() : '';
    if (!last || sanitizeProjects(doc.projects)?.length) return null;
    const directory = deps.resolveDirectoryCandidate(last);
    if (!directory || await directoryReachability.isUnreachable(directory)) return null;
    try {
      if (!(await fsPromises.stat(directory)).isDirectory() || await isChatDirectory(directory)) return null;
    } catch {
      return null;
    }
    const now = Date.now();
    return { id: createProjectIdFromPath(directory), path: directory, addedAt: now, lastOpenedAt: now };
  }

  async function readMigratedSettings({ surface = null }: API.SettingsReadOptions = {}) {
    await refreshCanonicalPaths(await readSettingsFromDisk({ surface }));
    const current = await readSettingsFromDisk({ surface });
    const first = adoptProject(upgradeDeps, current, await findLegacyProject(current));
    const second = upgrade(upgradeDeps, first.settings);
    const third = await stabilizeIds(second.settings);
    const last = migrateSettingsDocument(third.settings);
    const changed = [first, second, third, last].some(step => step.changed);
    const blocked = (['settings', 'preferences'] as const).some(source => files.isUnreadable(source) || files.hasUnreportedChanges(source));
    return { settings: last.settings, writable: changed && !blocked };
  }

  const applyRuntimeSettings = createRuntimeSettingsApplier({
    onManagedPluginSettingsChanged: deps.onManagedPluginSettingsChanged ?? (() => {}),
    onMessageSearchEnabledChanged: deps.onMessageSearchEnabledChanged ?? (() => {}),
    onPermissionDefaultModeChanged: deps.onPermissionDefaultModeChanged ?? (() => {}),
    onLastDirectoryChanged: deps.onLastDirectoryChanged ?? (() => {}),
    onOutboundProxyChanged: deps.onOutboundProxyChanged ?? (() => {}),
    onProjectsChanged: deps.onProjectsChanged ?? (() => {}),
  });
  const shared = { settingsFileState: files, writeJsonFileAtomic: publish, applyRuntimeSettings, settingsFilePath, preferencesFilePath };
  const exclusive = createExclusiveSettingsSave({ ...shared, sanitizeSettingsUpdate });
  const { readSettingsFromDiskMigrated, enqueue, updateSettingsFromDisk } = createMigratedSettingsReader({
    cleanupTempFiles: () => cleanupOrphanedSettingsTempFiles({ fsPromises, path, settingsFilePath, preferencesFilePath }),
    readSettings: readSettingsFromDisk, readMigratedSettings, writeSettings, exclusive,
  });
  const profileSync = createProfileSync({ ...shared, enqueue, exclusive, readPreferenceFields });

  async function syncTunnels(next: SettingsDocument, changes: ReturnType<typeof sanitizeSettingsUpdate>) {
    if (Object.hasOwn(changes, 'managedRemoteTunnelPresets')) await deps.syncManagedRemoteTunnelConfigWithPresets(next.managedRemoteTunnelPresets);
    const { managedRemoteTunnelPresetTokens: tokens } = changes;
    if (tokens) for (const update of tunnelTokens(next, tokens)) await deps.upsertManagedRemoteTunnelToken(update);
  }

  async function applyChanges(resolve: (current: SettingsDocument) => SettingsDocument, surface: API.SettingsReadOptions['surface']) {
    const { settings: current, profileUnreadable } = await readWithStatus({ surface });
    const requested = resolve(current);
    console.log('[persistSettings] Updating fields:', Object.keys(requested || {}).join(', ') || '(none)');
    const membership = readProjectMembershipChanges(requested);
    const changes = markChangesViewPick(sanitizeSettingsUpdate(requested));
    const refusedKeys = refuse(changes, isDeviceSettingsKey, isProfileSettingsKey, profileUnreadable);
    const merged = deps.mergePersistedSettings(current, changes, membership);
    const stable = await stabilizeIds(deps.normalizeSettingsPaths(merged).settings);
    let next = migrateSettingsRemoveApprovedDirectories(stable.settings).settings;
    if (Object.hasOwn(changes, 'projects') && Array.isArray(next.projects)) next = { ...next, projects: await validateProjects(next.projects) };
    next = withActiveProject(next);
    await syncTunnels(next, changes);
    const changedKeys = Object.keys(changes);
    const removed = membership.removedProjectIds.length > 0 || Object.keys(membership.projectRemovals).length > 0;
    if (removed && !changedKeys.includes('projects')) changedKeys.push('projects');
    await writeSettings(next, { surface, changedKeys, profileUnreadable });
    return { current, next, changedKeys, refusedKeys };
  }

  function persist(resolve: (current: SettingsDocument) => SettingsDocument, { surface = null, client = null }: API.SettingsReadOptions = {}, input: SettingsDocument = {}) {
    return enqueue(async () => {
      await refreshCanonicalPaths(await readSettingsFromDisk({ surface }), input, { projects: projectMembershipPaths(input) });
      const saved = await exclusive.exclusiveSave(async attempt => ({ ...await applyChanges(resolve, surface), retried: attempt > 1 }));
      await applyRuntimeSettings(saved.retried ? {} : saved.current, saved.next, saved.changedKeys);
      profileSync.notify(changeOfSave(saved.changedKeys, client));
      if (saved.refusedKeys.length) throw new Error(`Cannot replace unreadable preferences.json; not saved: ${saved.refusedKeys.join(', ')}`);
      return deps.formatSettingsResponse(saved.next);
    });
  }

  function announce(changes: SettingsFileChange[]) {
    for (const change of changes) profileSync.notify({ ...change, origin: 'external' });
    return changes;
  }
  exclusive.subscribeTakenIn(announce);
  const reconcile = exclusive.createReconcile(enqueue);
  const registerSessionProject = createSessionProjectRegistrar({
    save: operation => enqueue(async () => {
      await refreshCanonicalPaths(await readSettingsFromDisk());
      return exclusive.exclusiveSave(operation);
    }),
    settingsFileState: files, readSettingsStrict: readSettingsFromDiskStrict, sanitizeProjects,
    writeSettings: (text, expectedRevision) => publish(settingsFilePath, text, { expectedRevision }),
  });

  return {
    readSettingsFromDisk, readSettingsFromDiskStrict, readSettingsFromDiskMigrated, updateSettingsFromDisk, registerSessionProject,
    writeSettingsToDisk: (settings, options) => exclusive.withLock(() => writeSettings(settings, options)),
    persistSettings: (changes, options) => persist(() => changes, options, changes),
    persistResolvedSettings: persist,
    readAuthoritativeSettings: files.readAuthoritativeSettings, readAuthoritativeSkillCatalogs: files.readAuthoritativeSkillCatalogs,
    watchSettingsFiles: files.watch,
    reconcileExternalSettings: async change => announce(await reconcile(change)),
    subscribeTakenInSettings: exclusive.subscribeTakenIn, subscribeSettingsChanges: profileSync.subscribe,
    readProfile: profileSync.readProfile, importProfile: profileSync.importProfile, takeSetAsideSettingsFiles: files.takeSetAsideFiles,
  };
};
