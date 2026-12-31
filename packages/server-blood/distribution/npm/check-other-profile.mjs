import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

async function exercise(root) {
  const api = await import(pathToFileURL(resolve(root, 'lib/settings/settings-profile-sync.js')));
  const web = { value: 'blue', updatedAt: 123 };
  const previous = {
    lightThemeId: { value: 'green', updatedAt: 50, surfaces: { web } },
    darkThemeId: { value: 'black', updatedAt: 50 },
    nativeNotificationsEnabled: { value: true, updatedAt: 51 },
  };
  const units = api.profileUnitsOf(previous);
  assert.equal(Object.getPrototypeOf(units), null);
  assert.equal(units['lightThemeId@web'], 'blue');
  assert.ok(!('nativeNotificationsEnabled' in units));
  assert.ok(api.hasOnlyStartupProfileDefaults({ lightThemeId: 'openchamber-light' }));
  assert.ok(!api.hasOnlyStartupProfileDefaults(units));
  const next = { lightThemeId: 'yellow', 'lightThemeId@web': 'blue', 'lightThemeId@mobile': 'yellow' };
  const application = api.applyProfileUnits(previous, next, 200);
  assert.equal(application.fields.lightThemeId.surfaces.web, web);
  assert.equal(application.fields.nativeNotificationsEnabled, previous.nativeNotificationsEnabled);
  const changes = [];
  let invalid = true;
  const service = api.createProfileSync({
    enqueue: cb => cb(), exclusive: { exclusiveSave: cb => cb(0) },
    readPreferenceFields: async () => ({ status: 'ok', fields: previous, revision: 12 }),
    settingsFileState: { readForWrite: async () => ({ document: {}, revision: 23 }),
      validate: () => { if (invalid) throw new Error('invalid settings'); } },
    settingsFilePath: 'settings', preferencesFilePath: 'preferences',
    writeJsonFileAtomic: async (name, data, options) => changes.push([name, options]),
    applyRuntimeSettings: (before, after, keys) => changes.push([before.lightThemeId, after.lightThemeId, keys]),
  });
  const stop = service.subscribe(change => changes.push(change));
  const { revision } = await service.readProfile();
  assert.deepEqual(await service.importProfile(next, null), { result: 'changed' });
  assert.deepEqual(await service.importProfile(next, revision), { result: 'rejected' });
  assert.deepEqual(changes, []);
  invalid = false;
  const saved = await service.importProfile(next, revision);
  assert.equal(saved.result, 'applied');
  stop();
  service.notify(api.changeOfSave(['lightThemeId'], 'browser'));
  assert.equal(changes.length, 4);
  return { application, changes, revision, saved };
}
assert.deepEqual(await exercise(process.argv[3]), await exercise(process.argv[2]));
console.log('Profile surfaces, preserved identity, revision conflicts, validation and publication match');
