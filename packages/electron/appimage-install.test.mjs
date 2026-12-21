import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import electronUpdater from 'electron-updater';

import { makeAppImageInstallAtomic } from './appimage-install.mjs';

const OLD = 'old version';
const NEW = 'new version';
const quiet = { info() {}, warn() {}, error() {}, debug() {} };

const lab = (t, { name = 'openchamber.appimage', downloadRoot = os.tmpdir() } = {}) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-appimage-'));
  const downloads = fs.mkdtempSync(path.join(downloadRoot, 'openchamber-pending-'));
  t.after(() => {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(downloads, { recursive: true, force: true });
  });
  const appImagePath = path.join(root, name);
  const downloadedFile = path.join(downloads, 'OpenChamber-2.0.0-linux-x86_64.AppImage');
  fs.writeFileSync(appImagePath, OLD, { mode: 0o755 });
  fs.writeFileSync(downloadedFile, NEW, { mode: 0o644 });

  const updater = new electronUpdater.AppImageUpdater(null, {
    version: '1.0.0', name: 'fixture', isPackaged: true, whenReady: async () => {}, quit() {}, onQuit() {},
  });
  updater.logger = quiet;
  updater.downloadedUpdateHelper = {
    file: downloadedFile,
    downloadedFileInfo: { sha512: createHash('sha512').update(NEW).digest('base64') },
  };
  const errors = [];
  updater.on('error', (error) => errors.push(error));
  const started = [];
  updater.spawnLog = async (command) => { started.push(command); return true; };
  makeAppImageInstallAtomic({ updater, log: quiet, appImagePath });
  return { root, appImagePath, downloadedFile, updater, errors, started };
};

const assertOnly = ({ root, appImagePath }, content) => {
  assert.deepEqual(fs.readdirSync(root), [path.basename(appImagePath)]);
  assert.equal(fs.readFileSync(appImagePath, 'utf8'), content);
  assert.equal(fs.statSync(appImagePath).mode & 0o111, 0o111);
};

for (const name of ['openchamber.appimage', 'OpenChamber-1.0.0-linux-x86_64.AppImage']) {
  test(`an update of ${name} keeps the path the user launches`, (t) => {
    const value = lab(t, { name });
    assert.equal(value.updater.install(false, true), true);
    assertOnly(value, NEW);
    assert.deepEqual(value.started, [fs.realpathSync(value.appImagePath)]);
  });
}

test('an install on quit starts nothing', (t) => {
  const value = lab(t);
  assert.equal(value.updater.install(true, false), true);
  assertOnly(value, NEW);
  assert.deepEqual(value.started, []);
});

test('a missing download, and a second install after the first, leave a working app', (t) => {
  const value = lab(t);
  fs.rmSync(value.downloadedFile);
  assert.equal(value.updater.install(true, false), false);
  assertOnly(value, OLD);
  assert.equal(value.errors.length, 1);

  const twice = lab(t);
  assert.equal(twice.updater.install(true, false), true);
  twice.updater.quitAndInstallCalled = false;
  assert.equal(twice.updater.install(true, false), false);
  assertOnly(twice, NEW);
});

test('a damaged download leaves the old version', (t) => {
  const value = lab(t);
  fs.truncateSync(value.downloadedFile, 3);
  assert.equal(value.updater.install(false, true), false);
  assertOnly(value, OLD);
  assert.deepEqual(value.started, []);
});

test('a symlinked launch path stays a symlink', (t) => {
  const value = lab(t);
  const link = path.join(path.dirname(value.downloadedFile), 'openchamber');
  fs.symlinkSync(value.appImagePath, link);
  makeAppImageInstallAtomic({ updater: value.updater, log: quiet, appImagePath: link });
  assert.equal(value.updater.install(true, false), true);
  assert.equal(fs.readlinkSync(link), value.appImagePath);
  assertOnly(value, NEW);
});

test('an AppImage removed while it runs is not brought back', (t) => {
  const value = lab(t);
  fs.rmSync(value.appImagePath);
  assert.equal(value.updater.install(true, false), false);
  assert.deepEqual(fs.readdirSync(value.root), []);
});

const otherVolume = process.platform === 'linux' && fs.existsSync('/dev/shm')
  && fs.statSync('/dev/shm').dev !== fs.statSync(os.tmpdir()).dev;

test('a download on another filesystem replaces the app through a file beside it', {
  skip: !otherVolume && 'needs /dev/shm on its own filesystem',
}, (t) => {
  const value = lab(t, { downloadRoot: '/dev/shm' });
  fs.writeFileSync(path.join(value.root, '.openchamber.appimage.update'), 'left by a killed update');
  assert.equal(value.updater.install(true, false), true);
  assertOnly(value, NEW);
  assert.equal(fs.existsSync(value.downloadedFile), false);
});
