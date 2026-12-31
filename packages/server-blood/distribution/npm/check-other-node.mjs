import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { once } from 'node:events';

const profile = await fs.mkdtemp(path.join(tmpdir(), 'other-consumer-'));
const lib = path.resolve(process.argv[2], 'lib');
const load = name => import(pathToFileURL(path.join(lib, name + '.js')));
const vars = { HOME: profile, OPENCHAMBER_DATA_DIR: profile, PATH: profile, DO_NOT_TRACK: '1' };
Object.assign(process.env, vars);
delete process.env.OPENCHAMBER_RUNTIME;
delete process.env.OPENCHAMBER_PACKAGE_MANAGER;

const requests = [];
const registry = createServer(async (req, res) => {
  res.setHeader('content-type', 'application/json');
  if (req.url === '/update') {
    let text = '';
    for await (const chunk of req) text += chunk;
    requests.push(JSON.parse(text));
    return res.end(JSON.stringify({ latestVersion: '1.2.3', updateAvailable: false, nextSuggestedCheckInSec: 60 }));
  }
  if (req.url.endsWith('/1.2.3')) return res.end(JSON.stringify({ engines: { opencode: '>=v2.1.0' } }));
  res.end(JSON.stringify({ 'dist-tags': { latest: '1.2.3', canary: '1.2.4-canary.1.0' } }));
});
registry.listen(0, '127.0.0.1');
await once(registry, 'listening');
process.env.npm_config_registry = `http://127.0.0.1:${registry.address().port}/`;
process.env.OPENCHAMBER_UPDATE_API_URL = process.env.npm_config_registry + 'update';

try {
  const { createRealpathCache } = await load('path-realpath-cache');
  const rejection = new Error('test');
  let time = 0;
  let calls = 0;
  const cache = createRealpathCache({
    now: () => time, failureTtlMs: 2, successTtlMs: 5, maxEntries: 1,
    async realpath(key) { calls++; if (key === 'missing') throw rejection; return key.toUpperCase(); },
  });
  assert.deepEqual(await Promise.all([cache.resolve('a'), cache.resolve('a')]), ['A', 'A']);
  assert.equal(calls, 1);
  for (const tick of [0, 1, 2]) {
    time = tick;
    await assert.rejects(cache.resolve('missing'), error => error === rejection);
  }
  assert.equal(calls, 3);
  assert.equal(cache.size(), 1);
  const { whileReachable } = await load('directory-reachability/while-reachable');
  let checked = 0;
  await assert.rejects(whileReachable(profile, () => new Promise(() => {}), {
    checkDirectory: async () => ++checked === 1 ? 'available' : 'unreachable', recheckMs: 1,
  }), { code: 'DIRECTORY_UNREACHABLE', status: 503 });
  const { updateRawSettingsFile } = await load('settings/settings-update-read');
  const file = path.join(profile, 'settings.json');
  await updateRawSettingsFile(file, doc => { doc.test = true; });
  await updateRawSettingsFile(file, doc => { doc.test = false; return false; });
  assert.equal(JSON.parse(await fs.readFile(file, 'utf8')).test, true);
  await fs.writeFile(file, 'bad');
  await assert.rejects(updateRawSettingsFile(file, () => {}), /change was not saved/);
  assert.equal(await fs.readFile(file, 'utf8'), 'bad');
  const { cleanupOrphanedSettingsTempFiles } = await load('settings/settings-temp-cleanup');
  const stale = `${file}.tmp-2147483647-1-${randomUUID()}`;
  const link = `${file}.tmp-2147483647-1-${randomUUID()}`;
  await fs.writeFile(stale, 'old');
  await fs.symlink(file, link);
  await cleanupOrphanedSettingsTempFiles({
    fsPromises: fs, path, settingsFilePath: file, preferencesFilePath: path.join(profile, 'preferences.json'), now: Date.now() + 120000,
  });
  await assert.rejects(fs.stat(stale), { code: 'ENOENT' });
  assert.ok((await fs.lstat(link)).isSymbolicLink());

  const pm = await load('package-manager');
  const probe = await load('package-manager-probe');
  const prefix = await load('npm-install-prefix');
  const permissions = await load('npm-update-permissions');
  assert.equal(pm.getNpmUpdatePermissionError, permissions.getNpmUpdatePermissionError);
  const webId = pm.getOrCreateInstallId();
  assert.equal(pm.getOrCreateInstallId('../bad'), webId);
  assert.notEqual(pm.getOrCreateInstallId('vscode'), webId);
  assert.equal(pm.readUpdateChannel('1.0.0-canary.2'), 'canary');
  assert.equal(pm.readUpdateChannel('1.0.0'), 'stable');
  assert.equal(prefix.getNpmGlobalInstallPrefix('/opt/test/lib/node_modules/@openchamber/web', () => false), '/opt/test');
  assert.equal(prefix.getNpmGlobalInstallPrefix('/opt/.pnpm/lib/node_modules/@openchamber/web', () => false), null);
  assert.equal(prefix.quotePosixShellArg("a'b"), "'a'\\''b'");
  const env = { Path: 'relative;"C:\\My Tools"', PathExt: '.EXE;.cmd' };
  assert.equal(probe.findWindowsPackageManagerShim('npm', env, file => file.endsWith('.cmd')), 'C:\\My Tools\\npm.cmd');
  assert.equal(probe.findWindowsCommandInterpreter({ SystemRoot: 'C:\\Windows' }), 'C:\\Windows\\System32\\cmd.exe');
  const installer = path.join(profile, 'pnpm');
  await fs.writeFile(installer, `#!/bin/sh
case "$1" in
  --version) echo 10.4.0 ;;
  root) echo "$HOME/node_modules" ;;
  prefix) echo "$HOME" ;;
  add) echo "$@" > "$HOME/command" ;;
  list) echo "@openchamber/web@1.2.3" ;;
  *) exit 2 ;;
esac
`, { mode: 0o700 });
  process.env.OPENCHAMBER_PACKAGE_MANAGER = 'pnpm';
  const first = probe.detectPackageManagerInWorker(pm.detectPackageManagerDetails);
  const second = probe.detectPackageManagerInWorker(pm.detectPackageManagerDetails);
  assert.equal(first, second);
  const result = await first;
  assert.equal(result.reason, 'forced-env');
  assert.notEqual(result, pm.detectPackageManagerDetails());
  assert.equal(pm.detectPackageManager(), 'pnpm');
  assert.equal(pm.isUnmanagedInstall(), false);
  assert.equal(pm.getUpdateCommand(undefined, { targetVersion: 'v1.2.3' }),
    'pnpm add -g --allow-build=msgpackr-extract --allow-build=node-pty @openchamber/web@1.2.3');
  assert.throws(() => pm.getUpdateCommand('npm', { targetVersion: 'not-a-version' }), /Invalid target/);
  assert.equal(await pm.fetchRequiredOpenCodeVersion('bad'), null);
  assert.equal(await pm.fetchRequiredOpenCodeVersion('v1.2.3'), '2.1.0');
  const stable = await pm.checkForUpdates({ currentVersion: '1.2.3', reportUsage: true, installId: 'private-test' });
  assert.equal(stable.nextSuggestedCheckInSec, 60);
  assert.equal(stable.version, '1.2.3');
  assert.equal(stable.available, false);
  assert.equal(requests[0].reportUsage, false);
  assert.ok(!Object.hasOwn(requests[0], 'installId'));
  process.env.DO_NOT_TRACK = '0';
  process.env.OPENCHAMBER_ENTERPRISE_MODE = '1';
  const canary = await pm.checkForUpdates({ currentVersion: '1.2.4-canary.1.0', reportUsage: true, installId: 'private-test' });
  assert.equal(canary.version, '1.2.4-canary.1.0');
  assert.equal(canary.available, false);
  assert.equal(requests[1].reportUsage, false);
  assert.ok(!Object.hasOwn(requests[1], 'installId'));
  delete process.env.OPENCHAMBER_ENTERPRISE_MODE;
  await pm.checkForUpdates({ currentVersion: '1.2.3', reportUsage: true, installId: 'private-test' });
  assert.equal(requests[2].installId, 'private-test');
  assert.deepEqual(pm.executeUpdate('pnpm', { targetVersion: '1.2.3', silent: true }),
    { success: true, exitCode: 0, installedVersion: '1.2.3' });
  assert.match(await fs.readFile(path.join(profile, 'command'), 'utf8'), /@openchamber\/web@1.2.3/);
  console.log('Node worker, private package manager, caches and atomic settings passed');
} finally {
  registry.close();
  registry.closeAllConnections();
  await fs.rm(profile, { recursive: true, force: true });
}
