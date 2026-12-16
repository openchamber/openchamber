const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { app } = require('electron');
const { NsisUpdater } = require(process.env.UPDATER_FIXTURE_MODULE);

async function download() {
  const url = process.env.UPDATER_FIXTURE_URL;
  assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/$/);
  await app.whenReady();
  const updater = new NsisUpdater({ provider: 'generic', url, useMultipleRangeRequest: true });
  updater.updateConfigPath = process.env.UPDATER_FIXTURE_CONFIG;
  updater.forceDevUpdateConfig = true;
  updater.autoDownload = false;
  updater.autoInstallOnAppQuit = false;
  updater.disableWebInstaller = true;
  let downloaded;
  updater.once('update-downloaded', (event) => { downloaded = event.downloadedFile; });
  assert.equal((await updater.checkForUpdates()).isUpdateAvailable, true);
  const [file] = await updater.downloadUpdate();
  assert.equal(downloaded, file);
  console.log(`UPDATE_DOWNLOADED ${readFileSync(file).toString('hex')}`);
}

download().then(() => app.exit(0), (error) => {
  console.error(error);
  app.exit(1);
});
