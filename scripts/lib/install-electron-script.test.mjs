import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { installElectronScript } from './install-electron-script.mjs';

const stand = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-install-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const built = path.join(dir, 'build', 'OpenChamber.app');
  const installed = path.join(dir, 'Applications', 'OpenChamber.app');
  fs.mkdirSync(built, { recursive: true });
  fs.mkdirSync(installed, { recursive: true });
  fs.writeFileSync(path.join(built, 'version'), 'new');
  fs.writeFileSync(path.join(installed, 'version'), 'old');
  return { dir, built, installed, lock: path.join(dir, 'install.lock'), opened: path.join(dir, 'opened') };
};

const install = (paths, extra = {}) => spawnSync('/bin/sh', ['-c', installElectronScript({
  built: paths.built,
  installed: paths.installed,
  appId: 'dev.openchamber.not-installed-test',
  waitForPid: 999999,
  lock: paths.lock,
  openCommand: `touch ${JSON.stringify(paths.opened)} #`,
  notifyCommand: `echo >> ${JSON.stringify(path.join(paths.dir, 'notices'))}`,
  ...extra,
})], { encoding: 'utf8' });

test('the new build replaces the installed app, opens it and leaves nothing behind', { skip: process.platform !== 'darwin' }, (t) => {
  const paths = stand(t);
  const result = install(paths);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(fs.readFileSync(path.join(paths.installed, 'version'), 'utf8'), 'new');
  assert.equal(fs.existsSync(paths.opened), true);
  assert.equal(fs.existsSync(`${paths.installed}.new`), false);
  assert.equal(fs.existsSync(`${paths.installed}.previous`), false);
  assert.equal(fs.existsSync(paths.lock), false);
});

test('a second install while one runs leaves the app alone', { skip: process.platform !== 'darwin' }, (t) => {
  const paths = stand(t);
  fs.mkdirSync(paths.lock);
  const result = install(paths);
  assert.notEqual(result.status, 0);
  assert.equal(fs.readFileSync(path.join(paths.installed, 'version'), 'utf8'), 'old');
  assert.equal(fs.existsSync(paths.opened), false);
  assert.equal(fs.existsSync(path.join(paths.dir, 'notices')), true);
});

test('a build that cannot be copied leaves the installed app unchanged', { skip: process.platform !== 'darwin' }, (t) => {
  const paths = stand(t);
  const result = install({ ...paths, built: path.join(paths.dir, 'missing', 'OpenChamber.app') });
  assert.notEqual(result.status, 0);
  assert.equal(fs.readFileSync(path.join(paths.installed, 'version'), 'utf8'), 'old');
  assert.equal(fs.existsSync(paths.lock), false);
});
