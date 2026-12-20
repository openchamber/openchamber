import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

// Page heap is a machine-wide setting under HKLM, so this runs only on a
// disposable machine: .github/workflows/windows-fresh-install.yml.
const disposableWindows = { skip: !(process.platform === 'win32' && process.env.CI) && 'needs a disposable Windows machine' };
const ACCESS_VIOLATION = 0xC0000005;
// Page heap also stops the process when electron-builder's StdUtils plug-in
// unloads at the end, after everything is installed. The files and shortcuts
// below tell whether the install got that far.
const FINISHED = [0, 0xC0000421];
const NAME = 'openchamber-fresh-install-test';
const PRODUCT = 'OpenChamber Fresh Install Test';
const ELECTRON_DIR = import.meta.dirname;
const IMAGE_OPTIONS = 'HKLM\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Image File Execution Options';
const REGISTRY_VIEWS = ['/reg:32', '/reg:64'];

const installers = {};
let root;
let installDir;

const reg = (...args) => execFileSync('reg.exe', args, { stdio: 'ignore' });

const buildInstaller = async (name, include) => {
  const require = createRequire(import.meta.url);
  const { build, Platform, Arch } = require('electron-builder');
  const projectDir = path.join(root, name);
  const appDir = path.join(projectDir, 'app');
  const outDir = path.join(projectDir, 'dist');
  fs.mkdirSync(path.join(appDir, 'resources'), { recursive: true });
  fs.copyFileSync(process.execPath, path.join(appDir, `${PRODUCT}.exe`));
  fs.writeFileSync(path.join(appDir, 'resources', 'app.txt'), name);
  fs.writeFileSync(path.join(projectDir, 'package.json'), JSON.stringify({ name: NAME, version: '1.0.0', description: PRODUCT, author: 'OpenChamber', main: 'index.js' }));
  const { nsis } = JSON.parse(fs.readFileSync(path.join(ELECTRON_DIR, 'package.json'), 'utf8')).build;
  await build({
    projectDir,
    prepackaged: appDir,
    targets: Platform.WINDOWS.createTarget('nsis', Arch[process.arch]),
    publish: 'never',
    config: {
      appId: 'dev.openchamber.freshinstalltest',
      productName: PRODUCT,
      electronVersion: require('electron/package.json').version,
      directories: { output: outDir },
      win: { artifactName: `${NAME}-${name}.\${ext}` },
      nsis: { oneClick: nsis.oneClick, perMachine: nsis.perMachine, include, uninstallerIcon: path.join(ELECTRON_DIR, nsis.uninstallerIcon) },
    },
  });
  return path.join(outDir, `${NAME}-${name}.exe`);
};

const setPageHeap = (installer, enabled) => {
  const key = `${IMAGE_OPTIONS}\\${path.basename(installer)}`;
  for (const view of REGISTRY_VIEWS) {
    if (!enabled) {
      spawnSync('reg.exe', ['delete', key, '/f', view]);
      continue;
    }
    reg('add', key, '/v', 'GlobalFlag', '/t', 'REG_DWORD', '/d', '0x02000000', '/f', view);
    reg('add', key, '/v', 'PageHeapFlags', '/t', 'REG_DWORD', '/d', '3', '/f', view);
  }
};

const uninstall = () => {
  const uninstaller = path.join(installDir, `Uninstall ${PRODUCT}.exe`);
  if (fs.existsSync(uninstaller)) spawnSync(uninstaller, ['/S', `_?=${installDir}`], { windowsVerbatimArguments: true });
  fs.rmSync(installDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
};

before(async () => {
  if (disposableWindows.skip) return;
  root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'oc-fresh-install-')));
  installDir = path.join(process.env.LOCALAPPDATA, 'Programs', NAME);
  const emptyInclude = path.join(root, 'empty.nsh');
  fs.writeFileSync(emptyInclude, '');
  installers.ours = await buildInstaller('ours', path.join(ELECTRON_DIR, 'resources', 'installer.nsh'));
  installers.builders = await buildInstaller('builders', emptyInclude);
  for (const installer of Object.values(installers)) setPageHeap(installer, true);
}, { timeout: 300_000 });

after(() => {
  if (!root) return;
  for (const installer of Object.values(installers)) setPageHeap(installer, false);
  uninstall();
  fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
});

test('a first install reads nothing past the memory it was given', disposableWindows, () => {
  uninstall();
  const { status } = spawnSync(installers.ours, ['/S']);
  assert.ok(FINISHED.includes(status), `the installer exited with 0x${status.toString(16)}`);
  assert.equal(fs.readFileSync(path.join(installDir, 'resources', 'app.txt'), 'utf8'), 'ours');
  assert.ok(fs.existsSync(path.join(installDir, `Uninstall ${PRODUCT}.exe`)));
  assert.ok(fs.existsSync(path.join(process.env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs', `${PRODUCT}.lnk`)));
});

test("electron-builder's own macro still crashes, so ours is still needed", disposableWindows, () => {
  uninstall();
  assert.equal(
    spawnSync(installers.builders, ['/S']).status,
    ACCESS_VIOLATION,
    'electron-builder no longer reads past the folder name: delete resources/installer-user-folder.nsh and this file',
  );
  assert.equal(fs.existsSync(installDir), false);
});
