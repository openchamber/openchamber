import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

async function exercise(root) {
  const load = name => import(pathToFileURL(path.resolve(root, `lib/settings/${name}.js`)));
  const sidebar = await load('settings-sidebar');
  const { sidebarStringList } = await load('sidebar-schemas');
  const { registerProviderAccountSwitch } = await load('provider-account-switch');
  const { backupHiddenLegacyProfile } = await load('settings-legacy-profile-backup');
  const { createMigratedSettingsReader } = await load('settings-migrated-reader');
  const calls = [];
  const schema = sidebarStringList({ safeParse(value) { calls.push(value); return { success: true, data: value }; } });
  assert.deepEqual(schema.parse(['b', 'b', 'a']), ['b', 'a']);
  const custom = { kind: 'custom', id: 'my', name: ' 😀 '.repeat(42),
    filter: { text: [' hi ', 2, 'hi'], activity: 'bad', exclude: { states: ['running', 'bad'] } } };
  const builtin = { kind: 'builtin', id: 'chats' };
  const merged = sidebar.keepOmittedBuiltinSections([custom, builtin], [custom]);
  assert.equal(merged[1], builtin);
  const settings = {};
  sidebar.sanitizeSidebarSettings({
    sidebarSections: [...merged, custom, { ...custom, id: 'work' }],
    sidebarPinLists: [{ id: 'pinned', name: 'no' }, { id: 'yes', name: 'list' }],
    sidebarHiddenSections: [' a', 'a', 1], sidebarEdgePeekEnabled: false,
  }, settings);
  let put;
  registerProviderAccountSwitch({ get() {}, put(_path, handler) { put = handler; } },
    { persistResolvedSettings: async fn => fn({ accountSwitchProviders: ['x', 'x'] }) });
  const enabled = await put({ params: { providerId: 'p' }, body: { enabled: true } }, { json: result => result });
  const reader = createMigratedSettingsReader({
    cleanupTempFiles: async () => calls.push('cleanup'),
    readSettings: async ({ surface }) => ({ surface }),
    readMigratedSettings: async () => ({ settings: { name: 'test' }, writable: true }),
    writeSettings: async () => calls.push('write'),
    exclusive: { withLock: fn => fn(), exclusiveSave: fn => fn() },
  });
  const reads = await Promise.all(['desktop', 'web'].map(surface => reader.readSettingsFromDiskMigrated({ surface })));
  assert.equal(calls.filter(item => item === 'write').length, 1);
  const dir = await fs.mkdtemp(path.join(tmpdir(), 'legacy-'));
  try {
    const options = { fsPromises: fs, path, settingsFilePath: path.join(dir, 'settings.json'),
      settingsFileState: { readAccepted: source => source === 'settings' ? { lightThemeId: 'keep', darkThemeId: 'skip' }
        : { darkThemeId: { value: 'other' } } },
      replaceFile: fs.rename, flushToDisk: async () => calls.push('flush') };
    await backupHiddenLegacyProfile(options, '{}');
    await backupHiddenLegacyProfile(options, '{}');
    const backup = JSON.parse(await fs.readFile(path.join(dir, 'settings.legacy-profile.json'), 'utf8'));
    assert.deepEqual(backup, { lightThemeId: 'keep' });
    return { enabled, settings, reads, calls };
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
}
assert.deepEqual(await exercise(process.argv[3]), await exercise(process.argv[2]));
console.log('Sidebar schema callbacks, builtin identity, provider selection, migration queue and backup match');
