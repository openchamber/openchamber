import { execFileSync, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const ELECTRON_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STAGED = '.update-new';
const RETIRED = '.update-old';

export const TEST_APP = {
  name: 'openchamber-update-test',
  appId: 'dev.openchamber.updatetest',
  productName: 'OpenChamber Update Test',
};

export const buildTestInstaller = async ({ appDir, outDir, version, arch = process.arch, include }) => {
  const require = createRequire(import.meta.url);
  const { build, Platform, Arch } = require('electron-builder');
  const release = JSON.parse(fs.readFileSync(path.join(ELECTRON_DIR, 'package.json'), 'utf8'));
  const resource = (file) => path.join(ELECTRON_DIR, file);
  const projectDir = path.join(outDir, 'project');
  fs.mkdirSync(projectDir, { recursive: true });
  fs.writeFileSync(path.join(projectDir, 'package.json'), JSON.stringify({
    name: TEST_APP.name, version, description: 'Update test', author: 'OpenChamber', main: 'index.js',
  }));
  process.env.CSC_IDENTITY_AUTO_DISCOVERY = 'false';
  const [installer] = (await build({
    projectDir,
    prepackaged: appDir,
    targets: Platform.WINDOWS.createTarget('nsis', Arch[arch]),
    publish: 'never',
    config: {
      appId: TEST_APP.appId,
      productName: TEST_APP.productName,
      electronVersion: require('electron/package.json').version,
      directories: { output: outDir, buildResources: resource(release.build.directories.buildResources) },
      win: { icon: resource(release.build.win.icon), artifactName: 'update-test-${version}.${ext}' },
      nsis: {
        ...release.build.nsis,
        include: include ?? resource(release.build.nsis.include),
        installerIcon: resource(release.build.nsis.installerIcon),
        uninstallerIcon: resource(release.build.nsis.uninstallerIcon),
        installerHeaderIcon: resource(release.build.nsis.installerHeaderIcon),
      },
    },
  })).filter((file) => file.endsWith('.exe'));
  return installer;
};

const powershell = (script) => execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', windowsHide: true }).trim();

export const isRunning = (child) => child.exitCode === null && child.signalCode === null;

export const startInstaller = (installer, args) => spawn(installer, args, { stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: true });

export const waitForExit = (child) => (isRunning(child)
  ? new Promise((resolve, reject) => { child.once('exit', resolve); child.once('error', reject); })
  : Promise.resolve(child.exitCode));

export const runInstaller = async (installer, args) => waitForExit(startInstaller(installer, args));

export const killTree = async (child) => {
  spawnSync('taskkill.exe', ['/T', '/F', '/PID', String(child.pid)], { windowsHide: true });
  await waitForExit(child);
  await delay(500);
};

export const snapshot = (dir) => {
  const files = new Map();
  const walk = (relative) => {
    for (const entry of fs.readdirSync(path.join(dir, relative), { withFileTypes: true })) {
      const name = path.join(relative, entry.name);
      if (name === STAGED || name === RETIRED) continue;
      if (entry.isDirectory()) walk(name);
      else files.set(name, fs.statSync(path.join(dir, name)).size);
    }
  };
  if (fs.existsSync(dir)) walk('');
  return files;
};

const sameFiles = (left, right) => left.size === right.size && [...left].every(([name, size]) => right.get(name) === size);

export const leftovers = (dir) => [STAGED, RETIRED].filter((name) => fs.existsSync(path.join(dir, name)));

export const installedVersion = (dir, versions) => {
  const present = snapshot(dir);
  return Object.entries(versions).find(([, files]) => sameFiles(files, present))?.[0] ?? 'broken';
};

export const startedVersion = (dir, productName, script) => {
  const exe = path.join(dir, `${productName}.exe`);
  if (!fs.existsSync(exe)) return 'no executable';
  const result = spawnSync(exe, ['-p', script], { cwd: dir, encoding: 'utf8', windowsHide: true, timeout: 60_000, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } });
  return result.status === 0 ? result.stdout.trim() : 'does not start';
};

export const shortcutTargets = (productName) => JSON.parse(powershell(`
  $shell = New-Object -ComObject WScript.Shell
  $targets = @('Desktop', 'Programs') | ForEach-Object {
    $link = Join-Path ([Environment]::GetFolderPath($_)) '${productName}.lnk'
    if (Test-Path -LiteralPath $link) { $shell.CreateShortcut($link).TargetPath } else { '' }
  }
  ConvertTo-Json @($targets)
`));

export const runOnceCommand = () => powershell(`
  $key = Get-Item 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\RunOnce'
  $key.GetValueNames() | Where-Object { "$($key.GetValue($_))" -like '*update-test*' } | ForEach-Object { $key.GetValue($_) }
`);

export const uninstall = async (dir, productName) => {
  const uninstaller = path.join(dir, `Uninstall ${productName}.exe`);
  if (fs.existsSync(uninstaller)) await runInstaller(uninstaller, ['/S', `_?=${dir}`]);
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
};
