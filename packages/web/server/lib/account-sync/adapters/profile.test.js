import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createSettingsRuntime } from '../../settings/settings-runtime.js';
import { nodeCompression } from '../compression.js';
import { createSyncEngine } from '../engine.js';
import { startFakeSyncServer } from '../test-support/fake-sync-server.js';
import { createTestKeys, newSharedKeyring } from '../test-support/test-keys.js';
import { createHttpSyncTransport } from '../transport.js';
import { createProfileAdapter, PROFILE_KEY, PROFILE_NAMESPACE } from './profile.js';

let server;
let shared;
let roots;

beforeEach(async () => {
  server = await startFakeSyncServer();
  shared = newSharedKeyring();
  roots = [];
});

afterEach(async () => {
  await server.close();
  await Promise.all(roots.map((root) => fs.rm(root, { recursive: true, force: true })));
});

const createSettings = async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-profile-sync-'));
  roots.push(root);
  return createSettingsRuntime({
    fsPromises: fs, path, crypto,
    SETTINGS_FILE_PATH: path.join(root, 'settings.json'),
    sanitizeProjects: (projects) => (Array.isArray(projects) ? projects : []),
    sanitizeSettingsUpdate: (settings) => Object.fromEntries(Object.entries(settings).filter(([key, value]) => key !== 'fontSize' || typeof value === 'number')),
    mergePersistedSettings: (current, changes) => ({ ...current, ...changes }),
    normalizeSettingsPaths: (settings) => ({ settings, changed: false }),
    normalizeStringArray: (values) => (Array.isArray(values) ? values.filter((value) => typeof value === 'string') : []),
    formatSettingsResponse: (settings) => settings,
    resolveDirectoryCandidate: (value) => value,
    normalizeManagedRemoteTunnelHostname: (value) => value,
    normalizeManagedRemoteTunnelPresets: (value) => value,
    normalizeManagedRemoteTunnelPresetTokens: (value) => value,
    syncManagedRemoteTunnelConfigWithPresets: async () => {},
    upsertManagedRemoteTunnelToken: async () => {},
  });
};

const machine = async (name, checkpoint) => {
  const settingsRuntime = await createSettings();
  const deviceId = `device_${name}_00000000000`;
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), `oc-profile-engine-${name}-`));
  roots.push(dataDir);
  const adapter = createProfileAdapter({ settingsRuntime });
  const engine = createSyncEngine({
    dataDir,
    keys: createTestKeys(deviceId, shared),
    transport: createHttpSyncTransport({ baseUrl: server.url, token: async () => server.addDevice(deviceId) }),
    compression: nodeCompression,
    adapters: [adapter],
    policy: () => ({ accountSync: true, accountSyncSecrets: true }),
    kindEnabled: () => true,
    sleep: async () => undefined,
    checkpoint,
  });
  return { settingsRuntime, adapter, engine, sync: () => engine.syncNamespace(PROFILE_NAMESPACE) };
};

describe('profile adapter', () => {
  it('reads back exactly what it applied', async () => {
    const a = await machine('a');
    const b = await machine('b');
    await a.settingsRuntime.persistSettings({ themeId: 'nord', fontSize: 15, favoriteModels: [{ providerID: 'p', modelID: 'm' }] });
    await a.settingsRuntime.persistSettings({ fontSize: 18 }, { surface: 'mobile' });
    const read = await a.adapter.read(PROFILE_KEY);
    const before = await b.adapter.read(PROFILE_KEY);
    const [result] = await b.adapter.apply([{ type: 'put', key: PROFILE_KEY, scope: 'global', item: read.item, expectedRevision: before.revision }]);
    expect(result?.result).toBe('applied');
    expect(Buffer.from((await b.adapter.read(PROFILE_KEY)).item.body).equals(Buffer.from(read.item.body))).toBe(true);
    expect((await b.settingsRuntime.readSettingsFromDisk({ surface: 'mobile' })).fontSize).toBe(18);
    expect((await b.settingsRuntime.readSettingsFromDisk({ surface: 'web' })).fontSize).toBe(15);
  });

  it('answers changed when the profile moved after it was read', async () => {
    const b = await machine('b');
    const before = await b.adapter.read(PROFILE_KEY);
    await b.settingsRuntime.persistSettings({ themeId: 'moved' });
    const [result] = await b.adapter.apply([{ type: 'put', key: PROFILE_KEY, scope: 'global', item: before.item, expectedRevision: before.revision }]);
    expect(result?.result).toBe('changed');
    expect((await b.settingsRuntime.readSettingsFromDisk()).themeId).toBe('moved');
  });

  it('does not replace a first local preference saved after the scan found none', async () => {
    const a = await machine('a');
    const b = await machine('b');
    await a.settingsRuntime.persistSettings({ themeId: 'nord' });
    const read = await a.adapter.read(PROFILE_KEY);
    await b.settingsRuntime.persistSettings({ locale: 'uk' });
    const [result] = await b.adapter.apply([{ type: 'put', key: PROFILE_KEY, scope: 'global', item: read.item, expectedRevision: null }]);
    expect(result?.result).toBe('changed');
    expect((await b.settingsRuntime.readSettingsFromDisk()).locale).toBe('uk');
  });

  it('clears the synced preferences when the profile is deleted elsewhere, keeping machine-bound ones', async () => {
    const b = await machine('b');
    await b.settingsRuntime.persistSettings({ themeId: 'nord', nativeNotificationsEnabled: true });
    const before = await b.adapter.read(PROFILE_KEY);
    const [result] = await b.adapter.apply([{ type: 'delete', key: PROFILE_KEY, scope: 'global', expectedRevision: before.revision }]);
    expect(result?.result).toBe('applied');
    const settings = await b.settingsRuntime.readSettingsFromDisk();
    expect(settings.themeId).toBeUndefined();
    expect(settings.nativeNotificationsEnabled).toBe(true);
  });

  it('rejects a profile value this build cannot store and leaves the files as they were', async () => {
    const b = await machine('b');
    await b.settingsRuntime.persistSettings({ themeId: 'nord' });
    const before = await b.adapter.read(PROFILE_KEY);
    const body = new TextEncoder().encode(JSON.stringify({ fontSize: 'not a number', themeId: 'dracula' }));
    const [result] = await b.adapter.apply([{ type: 'put', key: PROFILE_KEY, scope: 'global', item: { ...before.item, body }, expectedRevision: before.revision }]);
    expect(result?.result).toBe('rejected');
    expect((await b.settingsRuntime.readSettingsFromDisk()).themeId).toBe('nord');
  });

  it('carries profile edits both ways and merges different keys edited on both machines', async () => {
    const a = await machine('a');
    const b = await machine('b');
    await a.settingsRuntime.persistSettings({ themeId: 'nord', locale: 'uk' });
    await a.sync();
    await b.sync();
    expect(await b.settingsRuntime.readSettingsFromDisk()).toMatchObject({ themeId: 'nord', locale: 'uk' });

    await a.settingsRuntime.persistSettings({ themeId: 'dracula' });
    await b.settingsRuntime.persistSettings({ fontSize: 17 });
    await a.sync();
    await b.sync();
    await a.sync();
    for (const side of [a, b]) {
      expect(await side.settingsRuntime.readSettingsFromDisk()).toMatchObject({ themeId: 'dracula', fontSize: 17, locale: 'uk' });
    }
  });

  it('adopts the account over seeded startup defaults, but asks before replacing a local preference', async () => {
    const a = await machine('a');
    const fresh = await machine('fresh');
    const configured = await machine('configured');
    await a.settingsRuntime.persistSettings({ responseStyleCustomInstructions: 'from the account' });
    await a.sync();

    await fresh.settingsRuntime.readSettingsFromDiskMigrated();
    await fresh.sync();
    expect(fresh.engine.status().namespaces.profile.state).toBe('idle');
    expect((await fresh.settingsRuntime.readSettingsFromDisk()).responseStyleCustomInstructions).toBe('from the account');

    await configured.settingsRuntime.readSettingsFromDiskMigrated();
    await configured.settingsRuntime.persistSettings({ notifyOnCompletion: false });
    await configured.sync();
    expect(configured.engine.status().namespaces.profile.state).toBe('needs-choice');
    expect((await configured.settingsRuntime.readSettingsFromDisk()).notifyOnCompletion).toBe(false);
    await configured.engine.chooseFirstSync('account');
    await configured.sync();
    expect((await configured.settingsRuntime.readSettingsFromDisk()).responseStyleCustomInstructions).toBe('from the account');
  });

  it('asks if the user saves a preference while replacing the startup defaults', async () => {
    const a = await machine('a');
    let typed = false;
    const b = await machine('b', async (point) => {
      if (point !== 'apply-journaled' || typed) return;
      typed = true;
      await b.settingsRuntime.persistSettings({ fontSize: 21 });
    });
    await a.settingsRuntime.persistSettings({ responseStyleCustomInstructions: 'from the account' });
    await a.sync();
    await b.settingsRuntime.readSettingsFromDiskMigrated();
    await b.sync();
    expect(b.engine.status().namespaces.profile.state).toBe('needs-choice');
    expect((await b.settingsRuntime.readSettingsFromDisk()).fontSize).toBe(21);
  });

  it('treats older empty notification templates as defaults and keeps a custom template', async () => {
    const b = await machine('b');
    const olderTemplates = {
      completion: { title: '', message: '' },
      error: { title: '', message: '' },
      question: { title: '', message: '' },
      subtask: { title: '', message: '' },
    };
    await b.settingsRuntime.persistSettings({ notificationTemplates: olderTemplates });
    expect(b.adapter.isFirstSyncDefault((await b.adapter.read(PROFILE_KEY)).item)).toBe(true);

    const customTemplates = { ...olderTemplates, workDone: { title: 'Ready to review', message: '' } };
    await b.settingsRuntime.persistSettings({ notificationTemplates: customTemplates });
    expect(b.adapter.isFirstSyncDefault((await b.adapter.read(PROFILE_KEY)).item)).toBe(false);
  });

  it('keeps instance, machine-bound and derived keys on their machine', async () => {
    const a = await machine('a');
    const b = await machine('b');
    await a.settingsRuntime.persistSettings({ themeId: 'nord', nativeNotificationsEnabled: true, themeVariant: 'dark', lastDirectory: '/home/a/work' });
    await b.settingsRuntime.persistSettings({ nativeNotificationsEnabled: false });
    await a.sync();
    await b.engine.chooseFirstSync('account');
    await b.sync();
    const settings = await b.settingsRuntime.readSettingsFromDisk();
    expect(settings).toMatchObject({ themeId: 'nord', nativeNotificationsEnabled: false });
    expect(settings.lastDirectory).toBeUndefined();
    expect(settings.themeVariant).toBeUndefined();
  });

  it('merges a save made while a round was applying instead of overwriting it', async () => {
    const a = await machine('a');
    let typed = false;
    const b = await machine('b', async (point) => {
      if (point !== 'scanned' || typed) return;
      typed = true;
      await b.settingsRuntime.persistSettings({ fontSize: 21 });
    });
    typed = true;
    await a.settingsRuntime.persistSettings({ themeId: 'nord' });
    await a.sync();
    await b.sync();
    await a.settingsRuntime.persistSettings({ themeId: 'dracula' });
    await a.sync();
    typed = false;
    await b.sync();
    expect(typed).toBe(true);
    expect(await b.settingsRuntime.readSettingsFromDisk()).toMatchObject({ themeId: 'dracula', fontSize: 21 });
    await b.sync();
    await a.sync();
    expect(await a.settingsRuntime.readSettingsFromDisk()).toMatchObject({ themeId: 'dracula', fontSize: 21 });
  });

  it('announces saves with the saving client, and imports once', async () => {
    const a = await machine('a');
    const b = await machine('b');
    const seen = [];
    b.settingsRuntime.subscribeSettingsChanges((change) => seen.push(change));
    await a.settingsRuntime.persistSettings({ themeId: 'nord' });
    await a.sync();
    await b.sync();
    await b.sync();
    expect(seen).toEqual([{ source: 'preferences', changedKeys: ['themeId'], origin: 'import' }]);
    await b.settingsRuntime.persistSettings({ fontSize: 13 }, { client: 'window-1' });
    expect(seen.slice(1)).toEqual([{ source: 'preferences', changedKeys: ['fontSize'], origin: 'save', client: 'window-1' }]);
  });
});
