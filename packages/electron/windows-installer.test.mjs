import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setImmediate as nextTurn } from 'node:timers/promises';
import {
  TEST_APP, buildTestInstaller, installedVersion, isRunning, killTree, leftovers, runInstaller, runOnceCommand, shortcutTargets, snapshot, startInstaller, startedVersion, uninstall, waitForExit,
} from './scripts/windows-installer-harness.mjs';

// Builds small installers from the real NSIS files and runs them, so it needs
// Windows. .github/workflows/windows-installer.yml runs it.
const windows = { skip: process.platform !== 'win32' && 'needs Windows' };
const PRODUCT = TEST_APP.productName;
const VERSION = "require('./resources/app.json').version";
const UPDATE = ['--updated', '/S'];
// Thousands of names in the top folder stretch the swap to a length that a
// kill can hit.
const TOP_LEVEL_FILES = 2000;

let root;
let installers;
let versions;
let installDir;

const writeApp = (dir, version, only) => {
  fs.mkdirSync(path.join(dir, 'resources', 'nested'), { recursive: true });
  fs.copyFileSync(process.execPath, path.join(dir, `${PRODUCT}.exe`));
  fs.writeFileSync(path.join(dir, 'resources', 'app.json'), JSON.stringify({ version }));
  fs.writeFileSync(path.join(dir, 'resources', 'nested', only), only);
  fs.writeFileSync(path.join(dir, only), only);
  // A different size per version tells a mix of both from either one.
  const filler = version.repeat(version === '1.0.0' ? 10 : 20);
  for (let index = 0; index < TOP_LEVEL_FILES; index += 1) fs.writeFileSync(path.join(dir, `file-${index}.txt`), filler);
};

// exFAT has no hard links, so the process names are absent there.
const withoutProcessNames = (files) => new Map([...files].filter(([name]) => !/^Open(Chamber \w+|Code)\.exe$/.test(name)));
const expectedFiles = (dir) => (fs.existsSync(path.join(dir, 'OpenCode.exe')) ? versions : {
  old: withoutProcessNames(versions.old), new: withoutProcessNames(versions.new),
});

// electron-builder's installer now and then crashes at the start of a fresh
// install, before it touches anything. Only that exit code gets another try.
const ACCESS_VIOLATION = 0xC0000005;
const installFresh = async (installer, dir) => {
  let code = ACCESS_VIOLATION;
  for (let attempt = 0; attempt < 5 && code === ACCESS_VIOLATION; attempt += 1) {
    await uninstall(dir, PRODUCT);
    code = await runInstaller(installer, ['/S', `/D=${dir}`]);
  }
  assert.equal(code, 0);
};

const installOld = async (dir = installDir) => {
  await installFresh(installers.old, dir);
  assert.equal(installedVersion(dir, expectedFiles(dir)), 'old');
};

const assertWhole = (dir, expected) => {
  assert.equal(installedVersion(dir, expectedFiles(dir)), expected);
  assert.equal(startedVersion(dir, PRODUCT, VERSION), expected === 'old' ? '1.0.0' : '2.0.0');
};

const updateLater = async (dir) => {
  assert.equal(await runInstaller(installers.new, UPDATE), 0);
  assertWhole(dir, 'new');
  assert.deepEqual(leftovers(dir), []);
};

const diskpart = (lines) => {
  const script = path.join(root, 'diskpart.txt');
  fs.writeFileSync(script, `${lines.join('\r\n')}\r\n`);
  execFileSync('diskpart.exe', ['/s', script], { windowsHide: true });
};

const withVolume = async (format, megabytes, run) => {
  const image = path.join(root, `${format}.vhdx`);
  const mount = path.join(root, `mount-${format}`);
  fs.mkdirSync(mount);
  try {
    diskpart([`create vdisk file="${image}" maximum=${megabytes} type=expandable`, 'attach vdisk', 'create partition primary', `format fs=${format} quick`, `assign mount="${mount}"`]);
    await run(path.join(mount, 'app'));
  } finally {
    await uninstall(path.join(mount, 'app'), PRODUCT);
    diskpart([`select vdisk file="${image}"`, 'detach vdisk']);
  }
};

before(async () => {
  if (windows.skip) return;
  // The long form: diskpart and shortcuts do not take RUNNER~1.
  root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'oc-installer-')));
  installDir = path.join(root, 'app with spaces');
  installers = {};
  versions = {};
  for (const [name, version] of [['old', '1.0.0'], ['new', '2.0.0']]) {
    const appDir = path.join(root, `payload-${name}`);
    writeApp(appDir, version, `only-in-${name}.txt`);
    installers[name] = await buildTestInstaller({ appDir, outDir: path.join(root, `dist-${name}`), version });
    await installFresh(installers[name], installDir);
    versions[name] = snapshot(installDir);
  }
}, { timeout: 600_000 });

after(async () => {
  if (!root) return;
  await uninstall(installDir, PRODUCT);
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
});

test('an update replaces every file, keeps the folder and the shortcuts, and leaves nothing behind', windows, async () => {
  await installOld();
  await updateLater(installDir);
  const exe = path.join(installDir, `${PRODUCT}.exe`).toLowerCase();
  assert.deepEqual(shortcutTargets(PRODUCT).map((target) => target.toLowerCase()), [exe, exe]);
  assert.ok(fs.existsSync(path.join(installDir, 'OpenCode.exe')));
});

test('an update killed while it swaps versions leaves one whole version', windows, async (t) => {
  const seen = { old: 0, new: 0 };
  // Each round lets the swap run longer before the kill, until one comes after
  // the swap is final.
  for (let turns = 0; seen.new === 0; turns = turns * 2 || 1000) {
    if (installedVersion(installDir, versions) !== 'old') await installOld();
    const child = startInstaller(installers.new, UPDATE);
    while (isRunning(child) && !leftovers(installDir).includes('.update-old')) await nextTurn();
    for (let turn = 0; turn < turns && isRunning(child) && !fs.existsSync(path.join(installDir, 'only-in-new.txt')); turn += 1) await nextTurn();
    if (isRunning(child)) await killTree(child);
    const version = installedVersion(installDir, versions);
    assertWhole(installDir, version);
    seen[version] += 1;
  }
  t.diagnostic(JSON.stringify(seen));
  assert.ok(seen.old > 0, 'no kill came before the swap was final');
  await updateLater(installDir);
});

test('an update leaves the old version when a file stays locked, and applies once it is free', windows, async () => {
  await installOld();
  const locker = spawn('powershell.exe', ['-NoProfile', '-Command', `$f = [IO.File]::Open('${path.join(installDir, 'resources', 'app.json')}', 'Open', 'Read', 'Read'); 'locked'; Start-Sleep 600`], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
  await new Promise((resolve) => { locker.stdout.once('data', resolve); });
  assert.notEqual(await runInstaller(installers.new, UPDATE), 0);
  await killTree(locker);
  assertWhole(installDir, 'old');
  await updateLater(installDir);
});

test('an update works while another program has the install folder as its current one', windows, async () => {
  await installOld();
  const other = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { cwd: installDir, stdio: 'ignore', windowsHide: true });
  try {
    await updateLater(installDir);
  } finally {
    await killTree(other);
  }
});

test('an app opened again while the update unpacks keeps running, and the update waits for the next time', windows, async () => {
  await installOld();
  const child = startInstaller(installers.new, UPDATE);
  while (isRunning(child) && !leftovers(installDir).includes('.update-new')) await nextTurn();
  const app = spawn(path.join(installDir, `${PRODUCT}.exe`), ['-e', 'setInterval(() => {}, 1000)'], { cwd: os.tmpdir(), stdio: 'ignore', windowsHide: true });
  assert.notEqual(await waitForExit(child), 0);
  assert.ok(isRunning(app));
  await killTree(app);
  assertWhole(installDir, 'old');
  await updateLater(installDir);
});

test('a full disk leaves the old version', windows, async () => {
  await withVolume('ntfs', 400, async (dir) => {
    await installOld(dir);
    const { bavail, bsize } = fs.statfsSync(dir);
    const ballast = path.join(path.dirname(dir), 'ballast.bin');
    execFileSync('fsutil.exe', ['file', 'createnew', ballast, String(bavail * bsize - 20 * 1024 * 1024)], { windowsHide: true });
    assert.notEqual(await runInstaller(installers.new, UPDATE), 0);
    assertWhole(dir, 'old');
    fs.rmSync(ballast);
    await updateLater(dir);
  });
});

test('on a volume without transactions, Windows finishes an interrupted swap at the next sign-in', windows, async (t) => {
  await withVolume('exfat', 1500, async (dir) => {
    await installOld(dir);
    const child = startInstaller(installers.new, UPDATE);
    while (isRunning(child) && fs.existsSync(path.join(dir, `${PRODUCT}.exe`))) await nextTurn();
    assert.ok(isRunning(child), 'the swap ended before it could be interrupted');
    await killTree(child);
    t.diagnostic(`after the kill: ${installedVersion(dir, expectedFiles(dir))}`);
    const [, command, args] = /^"(.+?)" (.+)$/.exec(runOnceCommand());
    // Interrupted again before it unpacked the new version: the old one is back.
    const again = startInstaller(command, args.split(' '));
    while (isRunning(again) && runOnceCommand() !== '') await nextTurn();
    assert.ok(isRunning(again), `the repair ended with ${again.exitCode} before it could be interrupted`);
    await killTree(again);
    assert.equal(startedVersion(dir, PRODUCT, VERSION), '1.0.0');
    assert.equal(await runInstaller(command, args.split(' ')), 0);
    assertWhole(dir, 'new');
    assert.deepEqual(leftovers(dir), []);
    assert.equal(runOnceCommand(), '');
  });
});
