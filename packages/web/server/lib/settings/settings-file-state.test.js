import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createSettingsFileState } from './settings-file-state.js';
import { folderWatchHarness } from '../fs/folder-watch-test-helpers.js';

const cleanups = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

const fixture = async ({ onChange, readFile = fs.readFile } = {}) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-settings-watch-'));
  const settingsFilePath = path.join(root, 'settings.json');
  const preferencesFilePath = path.join(root, 'preferences.json');
  await fs.writeFile(settingsFilePath, JSON.stringify({ lightThemeId: 'first' }));
  await fs.writeFile(preferencesFilePath, JSON.stringify({ version: 1, fields: {
    darkThemeId: { value: 'first', updatedAt: 1 },
  } }));
  let reads = 0;
  let validations = 0;
  const state = createSettingsFileState({
    fsPromises: { ...fs, readFile: (...args) => { reads++; return readFile(...args); } },
    path, settingsFilePath, preferencesFilePath,
    sanitizeSettingsUpdate: (document) => {
      validations++;
      return Object.fromEntries(Object.entries(document).filter(([, value]) => typeof value === 'string'));
    },
    logger: { warn: () => {} },
  });
  const clock = folderWatchHarness();
  const changes = [];
  const watch = state.watch({ onChange: async (change) => { await onChange?.(change); changes.push(change); }, fsWatch: clock.fsWatch, timers: clock.timers });
  await watch.ready;
  cleanups.push(async () => {
    watch.stop();
    await fs.rm(root, { recursive: true, force: true });
  });
  const settle = async () => { await watch.check(); await watch.check(); };
  return { root, settingsFilePath, preferencesFilePath, state, watch, clock, changes, reads: () => reads, validations: () => validations, settle };
};

describe('settings file state', () => {
  it('does not move aside a valid preference file published after a blank read', async () => {
    const observedBlank = Promise.withResolvers();
    const resumeRead = Promise.withResolvers();
    const { preferencesFilePath, state } = await fixture({
      async readFile(filePath, ...args) {
        const text = await fs.readFile(filePath, ...args);
        if (path.basename(filePath) === 'preferences.json' && text === '\0') {
          observedBlank.resolve();
          await resumeRead.promise;
        }
        return text;
      },
    });
    await fs.writeFile(preferencesFilePath, '\0');
    const read = state.read('preferences');
    try {
      await observedBlank.promise;
      const replacement = { version: 1, fields: { darkThemeId: { value: 'replacement', updatedAt: 2 } } };
      await fs.writeFile(preferencesFilePath, JSON.stringify(replacement));
      resumeRead.resolve();
      await expect(read).resolves.toMatchObject({ status: 'ok', document: replacement.fields });
      expect(JSON.parse(await fs.readFile(preferencesFilePath, 'utf8'))).toEqual(replacement);
      expect(state.takeSetAsideFiles()).toEqual([]);
    } finally {
      resumeRead.resolve();
      await read;
    }
  });

  it('reads settings and preferences saved by an editor that writes a byte order mark', async () => {
    const { settingsFilePath, preferencesFilePath, state } = await fixture();
    await fs.writeFile(settingsFilePath, '\uFEFF' + JSON.stringify({ lightThemeId: 'from-notepad' }));
    await fs.writeFile(preferencesFilePath, '\uFEFF' + JSON.stringify({ version: 1, fields: { darkThemeId: { value: 'from-notepad', updatedAt: 2 } } }));
    expect(await state.read('settings')).toMatchObject({ status: 'ok', document: { lightThemeId: 'from-notepad' } });
    expect((await state.read('preferences')).status).toBe('ok');
  });

  it('validates a settings file once per content and still rejects a changed invalid one', async () => {
    const { settingsFilePath, state, validations } = await fixture();
    const first = await state.read('settings');
    first.document.lightThemeId = 'mutated by a caller';
    const before = validations();
    for (let index = 0; index < 5; index++) {
      const again = await state.read('settings');
      expect(again).toMatchObject({ status: 'ok', document: { lightThemeId: 'first' } });
    }
    expect(validations()).toBe(before);
    await fs.writeFile(settingsFilePath, '{"lightThemeId":7}');
    expect((await state.read('settings')).status).toBe('failed');
  });

  it('reads settings authoritatively: a missing file is empty, an unreadable one rejects instead of reusing a document', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-settings-authoritative-'));
    cleanups.push(() => fs.rm(root, { recursive: true, force: true }));
    const settingsFilePath = path.join(root, 'settings.json');
    const state = createSettingsFileState({
      fsPromises: fs, path, settingsFilePath, preferencesFilePath: path.join(root, 'preferences.json'),
      sanitizeSettingsUpdate: (document) => document, logger: { warn: () => {} },
    });
    expect(await state.readAuthoritativeSettings()).toEqual({});
    await fs.writeFile(settingsFilePath, '{');
    await expect(state.readAuthoritativeSettings()).rejects.toThrow('Cannot read settings.json');
    await fs.writeFile(settingsFilePath, '{"leadsAutoCompact":false}');
    expect(await state.readAuthoritativeSettings()).toEqual({ leadsAutoCompact: false });
    await fs.writeFile(settingsFilePath, '{');
    await expect(state.readAuthoritativeSettings()).rejects.toThrow('Cannot read settings.json');
    await fs.writeFile(settingsFilePath, '{"themeId":"dark"}');
    expect(await state.readAuthoritativeSettings()).toEqual({ themeId: 'dark' });
  });

  it('does not let a late publication acknowledgment replace a newer externally read snapshot', async () => {
    const { state, settingsFilePath, settle, changes } = await fixture();
    const revision = state.getRevision('settings');
    await fs.writeFile(settingsFilePath, '{"lightThemeId":"newer"}');
    await state.read('settings');
    state.acknowledge(settingsFilePath, '{"lightThemeId":"first"}', { expectedRevision: revision });
    await fs.writeFile(settingsFilePath, '{');
    expect((await state.read('settings')).document.lightThemeId).toBe('newer');
    await fs.writeFile(settingsFilePath, '{"lightThemeId":"newer"}');
    await settle();
    expect(changes).toEqual([{ source: 'settings', changedKeys: ['lightThemeId'] }]);
  });
  it('retains native-shell fields without applying the UI settings-write validator to them', async () => {
    const { settingsFilePath, state, changes, settle } = await fixture();
    await fs.writeFile(settingsFilePath, '{"lightThemeId":"first","desktopLocalPort":1234,"desktopDefaultHostId":"local"}');
    await settle();
    expect((await state.read('settings')).status).toBe('ok');
    expect((await state.read('settings')).document.desktopLocalPort).toBe(1234);
    expect(changes).toEqual([]);
  });
  it('ignores key order and formatting changes within preference fields', async () => {
    const { preferencesFilePath, changes, settle } = await fixture();
    await fs.writeFile(preferencesFilePath, '{ "fields": { "darkThemeId": { "updatedAt": 1, "value": "first" } }, "version": 1 }');
    await settle();
    expect(changes).toEqual([]);
  });

  it('retries a failed publication rather than accepting it as delivered', async () => {
    let attempts = 0;
    const { settingsFilePath, watch, changes } = await fixture({ onChange: () => {
      if (++attempts === 1) throw new Error('Publication failed');
    } });
    await fs.writeFile(settingsFilePath, '{"lightThemeId":"second"}');
    await watch.check();
    await watch.check();
    expect(changes).toEqual([]);
    await watch.check();
    expect(attempts).toBe(2);
    expect(changes).toEqual([{ source: 'settings', changedKeys: ['lightThemeId'] }]);
  });

  it('stops before notifying another source while a callback is in flight', async () => {
    const entered = Promise.withResolvers();
    const release = Promise.withResolvers();
    let attempts = 0;
    const { settingsFilePath, preferencesFilePath, watch, clock } = await fixture({ onChange: async () => {
      attempts++;
      entered.resolve();
      await release.promise;
    } });
    await fs.writeFile(settingsFilePath, '{"lightThemeId":"second"}');
    await fs.writeFile(preferencesFilePath, '{"version":1,"fields":{"darkThemeId":{"value":"second","updatedAt":2}}}');
    await watch.check();
    const check = watch.check();
    await entered.promise;
    watch.stop();
    release.resolve();
    await check;
    expect(attempts).toBe(1);
    expect(clock.jobs.size).toBe(0);
  });

  it('does not replace an acknowledged publication with an older read completion', async () => {
    let blocked = false;
    const entered = Promise.withResolvers();
    const release = Promise.withResolvers();
    const { state, settingsFilePath } = await fixture({ readFile: async (...args) => {
      const text = await fs.readFile(...args);
      if (blocked) { entered.resolve(); await release.promise; }
      return text;
    } });
    blocked = true;
    const pending = state.read('settings');
    await entered.promise;
    const text = '{"lightThemeId":"published"}';
    await fs.writeFile(settingsFilePath, text);
    state.acknowledge(settingsFilePath, text);
    release.resolve();
    expect((await pending).document).toEqual({ lightThemeId: 'published' });
  });

  it('announces settled external changes from both files without values or unknown keys', async () => {
    const { settingsFilePath, preferencesFilePath, changes, settle } = await fixture();
    await fs.writeFile(settingsFilePath, JSON.stringify({ lightThemeId: 'second', privateUnknownField: 'not sent', constructor: 'not sent' }));
    await fs.writeFile(preferencesFilePath, JSON.stringify({ version: 1, fields: {
      darkThemeId: { surfaces: { desktop: { value: 'second', updatedAt: 2 } } },
    } }));
    await settle();
    expect(changes).toEqual([
      { source: 'settings', changedKeys: ['lightThemeId'] },
      { source: 'preferences', changedKeys: ['darkThemeId'] },
    ]);
    await settle();
    expect(changes).toHaveLength(2);
  });

  it('keeps each last valid document during partial, invalid and missing-after-valid saves', async () => {
    const { settingsFilePath, preferencesFilePath, state, changes, settle } = await fixture();
    for (const text of ['{', 'null', '[]', '{"lightThemeId":false}']) {
      await fs.writeFile(settingsFilePath, text);
      await settle();
      expect((await state.read('settings')).document).toEqual({ lightThemeId: 'first' });
    }
    await fs.writeFile(preferencesFilePath, '{"version":2,"fields":{}}');
    await settle();
    expect((await state.read('preferences')).document.darkThemeId.value).toBe('first');
    await fs.rm(settingsFilePath);
    await settle();
    expect((await state.read('settings')).status).toBe('failed');
    expect(changes).toEqual([]);
    await fs.writeFile(settingsFilePath, '{"lightThemeId":"recovered"}');
    await settle();
    expect(changes).toEqual([{ source: 'settings', changedKeys: ['lightThemeId'] }]);
  });

  it('suppresses the exact app publication without hiding a change to the other file', async () => {
    const { settingsFilePath, preferencesFilePath, state, changes, settle } = await fixture();
    const own = '{"lightThemeId":"own"}';
    await fs.writeFile(settingsFilePath, own);
    state.acknowledge(settingsFilePath, own);
    await fs.writeFile(preferencesFilePath, JSON.stringify({ version: 1, fields: {
      darkThemeId: { value: 'external', updatedAt: 2 },
    } }));
    await settle();
    expect(changes).toEqual([{ source: 'preferences', changedKeys: ['darkThemeId'] }]);
    await fs.writeFile(settingsFilePath, '{"lightThemeId":"external"}');
    await settle();
    expect(changes[1]).toEqual({ source: 'settings', changedKeys: ['lightThemeId'] });
  });

  it('does no idle disk work until the safety check and stops all scheduled work', async () => {
    const { state, clock, changes, reads, settingsFilePath, watch } = await fixture();
    const baseline = reads();
    await clock.advance(29_000);
    expect(reads()).toBe(baseline);
    await clock.advance(1000);
    expect(reads()).toBe(baseline + 2);
    const document = (await state.read('settings')).document;
    document.lightThemeId = 'caller mutation';
    expect((await state.read('settings')).document.lightThemeId).toBe('first');
    watch.stop();
    await fs.writeFile(settingsFilePath, '{"lightThemeId":"late"}');
    await clock.advance(60_000);
    expect(changes).toEqual([]);
    expect(clock.jobs.size).toBe(0);
  });

  it('watches resolved symlink target directories so external saves are noticed without the safety poll', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-settings-watch-symlink-'));
    const localDir = path.join(root, 'local');
    const sharedDir = path.join(root, 'shared');
    await fs.mkdir(localDir);
    await fs.mkdir(sharedDir);
    const settingsFilePath = path.join(localDir, 'settings.json');
    const preferencesFilePath = path.join(localDir, 'preferences.json');
    const sharedSettingsPath = path.join(sharedDir, 'settings.json');
    const sharedPreferencesPath = path.join(sharedDir, 'preferences.json');
    await fs.writeFile(sharedSettingsPath, JSON.stringify({ lightThemeId: 'first' }));
    await fs.writeFile(sharedPreferencesPath, JSON.stringify({ version: 1, fields: {
      darkThemeId: { value: 'first', updatedAt: 1 },
    } }));
    try {
      await fs.symlink(sharedSettingsPath, settingsFilePath, 'file');
      await fs.symlink(sharedPreferencesPath, preferencesFilePath, 'file');
    } catch (error) {
      if (error != null && Object(error) === error && error.code === 'EPERM') {
        await fs.rm(root, { recursive: true, force: true });
        return;
      }
      throw error;
    }
    const state = createSettingsFileState({
      fsPromises: fs, path, settingsFilePath, preferencesFilePath,
      sanitizeSettingsUpdate: (document) => document, logger: { warn: () => {} },
    });
    const clock = folderWatchHarness();
    const changes = [];
    const watch = state.watch({ onChange: async (change) => { changes.push(change); }, fsWatch: clock.fsWatch, timers: clock.timers });
    cleanups.push(async () => {
      watch.stop();
      await fs.rm(root, { recursive: true, force: true });
    });
    await watch.ready;

    const physicalSharedDir = await fs.realpath(sharedDir);
    const sharedWatchers = clock.watchers.filter((watcher) => watcher.root === physicalSharedDir);
    expect(sharedWatchers).toHaveLength(1);
    const tempPath = path.join(sharedDir, 'settings.json.tmp-other');
    await fs.writeFile(tempPath, JSON.stringify({ lightThemeId: 'second' }));
    await fs.rename(tempPath, sharedSettingsPath);
    sharedWatchers[0].signal();
    await clock.advance(1000);
    await watch.check();
    expect(changes).toEqual([{ source: 'settings', changedKeys: ['lightThemeId'] }]);
  });

  it('re-attaches target watches when a symlink is retargeted without duplicate or leaked watchers', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-settings-watch-retarget-'));
    const localDir = path.join(root, 'local');
    const sharedA = path.join(root, 'shared-a');
    const sharedB = path.join(root, 'shared-b');
    await fs.mkdir(localDir);
    await fs.mkdir(sharedA);
    await fs.mkdir(sharedB);
    const settingsFilePath = path.join(localDir, 'settings.json');
    const preferencesFilePath = path.join(localDir, 'preferences.json');
    const settingsA = path.join(sharedA, 'settings.json');
    const settingsB = path.join(sharedB, 'settings.json');
    await fs.writeFile(settingsA, JSON.stringify({ lightThemeId: 'a' }));
    await fs.writeFile(settingsB, JSON.stringify({ lightThemeId: 'b' }));
    await fs.writeFile(preferencesFilePath, JSON.stringify({ version: 1, fields: {} }));
    try {
      await fs.symlink('../shared-a/settings.json', settingsFilePath, 'file');
    } catch (error) {
      await fs.rm(root, { recursive: true, force: true });
      if (error != null && Object(error) === error && error.code === 'EPERM') return;
      throw error;
    }
    const state = createSettingsFileState({
      fsPromises: fs, path, settingsFilePath, preferencesFilePath,
      sanitizeSettingsUpdate: (document) => document, logger: { warn: () => {} },
    });
    const clock = folderWatchHarness();
    const changes = [];
    const watch = state.watch({ pollMs: 100, onChange: async (change) => { changes.push(change); }, fsWatch: clock.fsWatch, timers: clock.timers });
    cleanups.push(async () => {
      watch.stop();
      await fs.rm(root, { recursive: true, force: true });
    });
    await watch.ready;

    const physicalA = await fs.realpath(sharedA);
    const physicalB = await fs.realpath(sharedB);
    const activeRoots = () => clock.watchers.filter((watcher) => !watcher.closed).map((watcher) => watcher.root).sort();
    expect(activeRoots()).toEqual([localDir, physicalA].sort());
    const watcherA = clock.watchers.find((watcher) => watcher.root === physicalA && !watcher.closed);
    expect(watcherA).toBeDefined();

    await fs.unlink(settingsFilePath);
    await fs.symlink('../shared-b/settings.json', settingsFilePath, 'file');
    clock.watchers.find((watcher) => watcher.root === localDir && !watcher.closed).signal();
    await clock.advance(100);
    expect(watcherA.closed).toBe(true);
    expect(activeRoots()).toEqual([localDir, physicalB].sort());
    expect(clock.watchers.filter((watcher) => watcher.root === localDir)).toHaveLength(1);
    expect(clock.watchers.filter((watcher) => watcher.root === physicalB)).toHaveLength(1);

    await clock.advance(100);
    expect(changes).toEqual([{ source: 'settings', changedKeys: ['lightThemeId'] }]);

    await fs.writeFile(settingsB, JSON.stringify({ lightThemeId: 'b-updated' }));
    const watcherB = clock.watchers.find((watcher) => watcher.root === physicalB && !watcher.closed);
    expect(watcherB).toBeDefined();
    watcherB.signal();
    await clock.advance(100);
    await clock.advance(100);
    expect(changes).toEqual([
      { source: 'settings', changedKeys: ['lightThemeId'] },
      { source: 'settings', changedKeys: ['lightThemeId'] },
    ]);

    await fs.unlink(settingsFilePath);
    await fs.symlink('../shared-a/settings.json', settingsFilePath, 'file');
    clock.watchers.find((watcher) => watcher.root === localDir && !watcher.closed).signal();
    await clock.advance(100);
    await clock.advance(100);
    expect(activeRoots()).toEqual([localDir, physicalA].sort());
    expect(clock.watchers.filter((watcher) => watcher.root === physicalB && !watcher.closed)).toHaveLength(0);
    expect(clock.watchers.filter((watcher) => watcher.root === physicalA && !watcher.closed)).toHaveLength(1);

    watch.stop();
    expect(activeRoots()).toEqual([]);
    expect(clock.jobs.size).toBe(0);
  });

  it('watches intermediate symlink directories in a chain and re-attaches them on retarget', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-settings-watch-chain-'));
    const localDir = path.join(root, 'local');
    const dotfilesDir = path.join(root, 'dotfiles');
    const storeA = path.join(root, 'store-a');
    const storeB = path.join(root, 'store-b');
    await Promise.all([localDir, dotfilesDir, storeA, storeB].map((dir) => fs.mkdir(dir)));
    const settingsFilePath = path.join(localDir, 'settings.json');
    const preferencesFilePath = path.join(localDir, 'preferences.json');
    const intermediateLink = path.join(dotfilesDir, 'link');
    await fs.writeFile(path.join(storeA, 'settings.json'), JSON.stringify({ lightThemeId: 'a' }));
    await fs.writeFile(path.join(storeB, 'settings.json'), JSON.stringify({ lightThemeId: 'b' }));
    await fs.writeFile(preferencesFilePath, JSON.stringify({ version: 1, fields: {} }));
    try {
      await fs.symlink('../dotfiles/link', settingsFilePath, 'file');
      await fs.symlink('../store-a/settings.json', intermediateLink, 'file');
    } catch (error) {
      await fs.rm(root, { recursive: true, force: true });
      if (error != null && Object(error) === error && error.code === 'EPERM') return;
      throw error;
    }
    const state = createSettingsFileState({
      fsPromises: fs, path, settingsFilePath, preferencesFilePath,
      sanitizeSettingsUpdate: (document) => document, logger: { warn: () => {} },
    });
    const clock = folderWatchHarness();
    const changes = [];
    const watch = state.watch({ pollMs: 100, onChange: async (change) => { changes.push(change); }, fsWatch: clock.fsWatch, timers: clock.timers });
    cleanups.push(async () => {
      watch.stop();
      await fs.rm(root, { recursive: true, force: true });
    });
    await watch.ready;

    const physicalDotfiles = await fs.realpath(dotfilesDir);
    const physicalA = await fs.realpath(storeA);
    const physicalB = await fs.realpath(storeB);
    const activeRoots = () => clock.watchers.filter((watcher) => !watcher.closed).map((watcher) => watcher.root).sort();
    expect(activeRoots()).toEqual([localDir, physicalDotfiles, physicalA].sort());
    const watcherA = clock.watchers.find((watcher) => watcher.root === physicalA && !watcher.closed);
    const dotfilesWatcher = clock.watchers.find((watcher) => watcher.root === physicalDotfiles && !watcher.closed);
    expect(watcherA).toBeDefined();
    expect(dotfilesWatcher).toBeDefined();

    await fs.unlink(intermediateLink);
    await fs.symlink('../store-b/settings.json', intermediateLink, 'file');
    dotfilesWatcher.signal();
    await clock.advance(100);
    expect(watcherA.closed).toBe(true);
    expect(activeRoots()).toEqual([localDir, physicalDotfiles, physicalB].sort());
    expect(clock.watchers.filter((watcher) => !watcher.closed)).toHaveLength(3);
    expect(clock.watchers.filter((watcher) => watcher.root === physicalDotfiles)).toHaveLength(1);
    expect(dotfilesWatcher.closed).toBe(false);

    await clock.advance(100);
    expect(changes).toEqual([{ source: 'settings', changedKeys: ['lightThemeId'] }]);

    await fs.writeFile(path.join(storeB, 'settings.json'), JSON.stringify({ lightThemeId: 'b-updated' }));
    const watcherB = clock.watchers.find((watcher) => watcher.root === physicalB && !watcher.closed);
    expect(watcherB).toBeDefined();
    watcherB.signal();
    await clock.advance(100);
    await clock.advance(100);
    expect(changes).toEqual([
      { source: 'settings', changedKeys: ['lightThemeId'] },
      { source: 'settings', changedKeys: ['lightThemeId'] },
    ]);

    watch.stop();
    expect(activeRoots()).toEqual([]);
    expect(clock.jobs.size).toBe(0);
  });

  it('does not settle a valid intermediate save after the file becomes invalid', async () => {
    const { settingsFilePath, changes, watch } = await fixture();
    await fs.writeFile(settingsFilePath, '{"lightThemeId":"intermediate"}');
    await watch.check();
    await fs.writeFile(settingsFilePath, '{');
    await watch.check();
    await watch.check();
    expect(changes).toEqual([]);
  });
});

describe('settings file state with the real sanitizer', () => {
  // #7582: sanitizeSettingsUpdate folds the legacy queueModeEnabled switch into
  // followUpBehavior and never echoes the input key, so a file that still held
  // it was reported unreadable, its projects vanished and every save was refused.
  const realSanitizer = async () => {
    const { createSettingsHelpers } = await import('./settings-helpers.js');
    return createSettingsHelpers({
      normalizePathForPersistence: (value) => value,
      normalizeDirectoryPath: (value) => value,
      normalizeTunnelBootstrapTtlMs: (value) => value,
      normalizeTunnelSessionTtlMs: (value) => value,
      normalizeTunnelProvider: (value) => value,
      normalizeTunnelMode: (value) => value,
      normalizeOptionalPath: (value) => value,
      normalizeManagedRemoteTunnelHostname: (value) => value,
      normalizeManagedRemoteTunnelPresets: () => undefined,
      normalizeManagedRemoteTunnelPresetTokens: () => undefined,
      sanitizeTypographySizesPartial: () => undefined,
      normalizeStringArray: (input) => input,
      sanitizeModelRefs: () => undefined,
      sanitizeSkillCatalogs: () => undefined,
      sanitizeProjects: () => undefined,
    }).sanitizeSettingsUpdate;
  };
  const legacyFixture = async ({ settings, preferences }) => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-settings-legacy-'));
    cleanups.push(() => fs.rm(root, { recursive: true, force: true }));
    const settingsFilePath = path.join(root, 'settings.json');
    const preferencesFilePath = path.join(root, 'preferences.json');
    await fs.writeFile(settingsFilePath, JSON.stringify(settings));
    await fs.writeFile(preferencesFilePath, JSON.stringify(preferences));
    return createSettingsFileState({
      fsPromises: fs, path, settingsFilePath, preferencesFilePath,
      sanitizeSettingsUpdate: await realSanitizer(),
      logger: { warn: () => {} },
    });
  };

  it('reads and writes a settings.json that still holds the legacy queueModeEnabled', async () => {
    const state = await legacyFixture({
      settings: { queueModeEnabled: false, lightThemeId: 'first' },
      preferences: { version: 1, fields: {} },
    });
    const read = await state.read('settings');
    expect(read.status).toBe('ok');
    expect(read.document.lightThemeId).toBe('first');
    expect((await state.readForWrite('settings')).status).toBe('ok');
  });

  it('reads and writes a preferences.json that still holds the legacy queueModeEnabled', async () => {
    const state = await legacyFixture({
      settings: {},
      preferences: { version: 1, fields: { queueModeEnabled: { value: false, updatedAt: 0 } } },
    });
    expect((await state.read('preferences')).status).toBe('ok');
    expect((await state.readForWrite('preferences')).status).toBe('ok');
  });

  it('still refuses a legacy queueModeEnabled that is not a boolean', async () => {
    const state = await legacyFixture({
      settings: { queueModeEnabled: 'yes' },
      preferences: { version: 1, fields: {} },
    });
    expect((await state.read('settings')).status).toBe('failed');
  });

  it('still refuses a nonempty usage map that holds only malformed entries', async () => {
    const original = { version: 1, fields: { usageExpandedFamilies: { value: { claude: 42 }, updatedAt: 1 } } };
    const state = await legacyFixture({ settings: {}, preferences: original });
    expect((await state.read('preferences')).status).toBe('failed');
  });

  it('reads and prepares writes for settings.json and preferences.json holding empty usage and effort maps', async () => {
    const state = await legacyFixture({
      settings: {
        lightThemeId: 'first',
        usageSelectedModels: {},
        usageCollapsedFamilies: {},
        usageExpandedFamilies: {},
        usageModelGroups: {},
        recentEfforts: {},
        lastUsedEfforts: {},
      },
      preferences: {
        version: 1,
        fields: {
          usageSelectedModels: { value: {}, updatedAt: 1 },
          usageCollapsedFamilies: { value: { anthropic: [] }, updatedAt: 1 },
          usageExpandedFamilies: { value: { claude: [] }, updatedAt: 1 },
          usageModelGroups: { value: {}, updatedAt: 1 },
          recentEfforts: { value: {}, updatedAt: 1 },
          lastUsedEfforts: { value: {}, updatedAt: 1 },
        },
      },
    });

    const settingsRead = await state.read('settings');
    expect(settingsRead.status).toBe('ok');
    expect(settingsRead.document.lightThemeId).toBe('first');
    expect(state.isUnreadable('settings')).toBe(false);
    expect((await state.readForWrite('settings')).status).toBe('ok');

    const preferencesRead = await state.read('preferences');
    expect(preferencesRead.status).toBe('ok');
    expect(state.isUnreadable('preferences')).toBe(false);
    expect((await state.readForWrite('preferences')).status).toBe('ok');
  });
});
