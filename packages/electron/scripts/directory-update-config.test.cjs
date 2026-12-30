const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { AppUpdater } = require('electron-updater/out/AppUpdater');
const { writeDirectoryUpdateConfig } = require('./directory-update-config.cjs');

test('a Mac directory build supplies the cache configuration omitted by electron-builder', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'directory-updater-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const packager = { config: require('../package.json').build, appInfo: { updaterCacheDirName: 'fixture-updater' } };
  const app = { version: '2.11.1', appUpdateConfigPath: path.join(root, 'app-update.yml'), baseCachePath: root };
  for (const name of ['dmg', 'zip']) {
    writeDirectoryUpdateConfig({ targets: [{ name }], packager }, root);
    assert.equal(fs.existsSync(app.appUpdateConfigPath), false);
  }
  await assert.rejects(new AppUpdater(null, app).getOrCreateDownloadHelper(), { code: 'ENOENT' });
  writeDirectoryUpdateConfig({ targets: [{ name: 'dir' }], packager }, root);
  const helper = await new AppUpdater(null, app).getOrCreateDownloadHelper();
  assert.equal(helper.cacheDir, path.join(root, 'fixture-updater'));
});
