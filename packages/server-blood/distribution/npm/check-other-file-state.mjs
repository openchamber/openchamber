import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';

async function exercise(root) {
  const load = name => import(pathToFileURL(path.resolve(root, `lib/settings/settings-${name}.js`)));
  const { createSettingsFileState, SettingsWriteConflict } = await load('file-state');
  const { createProfileSync } = await load('profile-sync');
  const dir = await fs.mkdtemp(path.join(tmpdir(), 'file-state-'));
  const settingsFilePath = path.join(dir, 'settings.json');
  const preferencesFilePath = path.join(dir, 'preferences.json');
  const warnings = [];
  const changes = [];
  let deferred;
  const instance = createSettingsFileState({
    settingsFilePath, preferencesFilePath, path, logger: { warn: text => warnings.push(text) },
    sanitizeSettingsUpdate: doc => doc,
    fsPromises: { ...fs, readFile: (...args) => deferred ? deferred.promise : fs.readFile(...args) },
  });
  let watcher;
  try {
    await fs.writeFile(settingsFilePath, '{"lightThemeId":"red"}');
    const first = await instance.read('settings');
    first.document.lightThemeId = 'mutated';
    assert.equal(instance.readAccepted('settings').lightThemeId, 'red');
    deferred = Promise.withResolvers();
    const stale = instance.read('settings');
    instance.acknowledge(settingsFilePath, '{"lightThemeId":"blue"}', { expectedRevision: first.revision });
    deferred.resolve('{"lightThemeId":"old"}');
    deferred = null;
    assert.equal((await stale).document.lightThemeId, 'blue');
    await fs.writeFile(settingsFilePath, '{');
    assert.equal((await instance.read('settings')).status, 'failed');
    await assert.rejects(instance.readAuthoritativeSettings());
    assert.equal(warnings.length, 1);
    await fs.unlink(settingsFilePath);
    const restore = await instance.readForWrite('settings');
    await fs.writeFile(settingsFilePath, '{"lightThemeId":"restored"}');
    watcher = instance.watch({ onChange: change => changes.push(change), pollMs: 60000 });
    await watcher.ready;
    await fs.writeFile(settingsFilePath, '{"lightThemeId":"external"}');
    await watcher.check();
    await watcher.check();
    assert.deepEqual(changes, [{ source: 'settings', changedKeys: ['lightThemeId'] }]);
    watcher.stop();
    await fs.writeFile(preferencesFilePath, '\0  ');
    assert.equal((await instance.read('preferences')).status, 'missing');
    assert.match(instance.takeSetAsideFiles()[0], /^preferences.json.damaged-/);
    assert.deepEqual(instance.takeSetAsideFiles(), []);
    const profile = createProfileSync({ enqueue: async () => { throw new SettingsWriteConflict(); } });
    assert.deepEqual(await profile.importProfile({}, null), { result: 'changed' });
    return { changes, restore, reported: instance.readReported('settings'), revision: instance.getRevision('settings') };
  } finally {
    watcher?.stop();
    await fs.rm(dir, { recursive: true, force: true });
  }
}
assert.deepEqual(await exercise(process.argv[3]), await exercise(process.argv[2]));
console.log('Stale read, missing file recovery, settings watcher, blank backup and conflict class identity match');
