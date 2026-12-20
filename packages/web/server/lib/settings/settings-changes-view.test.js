import { afterEach, describe, expect, test } from 'bun:test';
import crypto from 'node:crypto';
import fsPromises from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createSettingsRuntime } from './settings-runtime.js';

const roots = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => fsPromises.rm(root, { recursive: true, force: true })));
});

const same = (value) => value;
const startServer = (settingsFilePath) => createSettingsRuntime({
  fsPromises, path, crypto,
  SETTINGS_FILE_PATH: settingsFilePath,
  sanitizeProjects: same,
  sanitizeSettingsUpdate: same,
  mergePersistedSettings: (current, changes) => ({ ...current, ...changes }),
  normalizeSettingsPaths: (settings) => ({ settings, changed: false }),
  normalizeStringArray: same,
  formatSettingsResponse: same,
  resolveDirectoryCandidate: same,
  normalizeManagedRemoteTunnelHostname: same,
  normalizeManagedRemoteTunnelPresets: same,
  normalizeManagedRemoteTunnelPresetTokens: same,
  syncManagedRemoteTunnelConfigWithPresets: async () => {},
  upsertManagedRemoteTunnelToken: async () => {},
});

const storedProfile = async (fields) => {
  const root = await fsPromises.mkdtemp(path.join(os.tmpdir(), 'oc-changes-view-'));
  roots.push(root);
  const settingsFilePath = path.join(root, 'settings.json');
  await fsPromises.writeFile(settingsFilePath, '{}');
  await fsPromises.writeFile(path.join(root, 'preferences.json'), JSON.stringify({
    version: 1,
    fields: Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, { value, updatedAt: 1 }])),
  }));
  return settingsFilePath;
};

describe('Changes view reset', () => {
  test('turns the old stored default into Tree view once and keeps a later pick of Flat list across restarts', async () => {
    const file = await storedProfile({ gitChangesViewMode: 'flat' });
    expect(await startServer(file).readSettingsFromDiskMigrated({ surface: 'web' })).toMatchObject({
      gitChangesViewMode: 'tree', gitChangesViewModeExplicit: false,
    });

    await startServer(file).persistSettings({ gitChangesViewMode: 'flat', gitChangesViewModeExplicit: true }, { surface: 'web' });
    for (const surface of ['web', 'desktop', 'mobile']) {
      expect(await startServer(file).readSettingsFromDiskMigrated({ surface })).toMatchObject({
        gitChangesViewMode: 'flat', gitChangesViewModeExplicit: true,
      });
    }
  });

  test('keeps a stored Tree view as a choice', async () => {
    const file = await storedProfile({ gitChangesViewMode: 'tree' });
    expect(await startServer(file).readSettingsFromDiskMigrated()).toMatchObject({
      gitChangesViewMode: 'tree', gitChangesViewModeExplicit: true,
    });
  });

  test('keeps a pick saved by a client that does not send the marker', async () => {
    const file = await storedProfile({});
    await startServer(file).persistSettings({ gitChangesViewMode: 'flat' });
    expect(await startServer(file).readSettingsFromDiskMigrated()).toMatchObject({ gitChangesViewMode: 'flat' });
  });

  test('leaves a profile that never stored the setting alone', async () => {
    const file = await storedProfile({ fontSize: 110 });
    expect(await startServer(file).readSettingsFromDiskMigrated()).not.toHaveProperty('gitChangesViewMode');
  });
});
