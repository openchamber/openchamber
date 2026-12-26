import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { createWindowsAppDiscovery } from './windows-app-discovery.mjs';

const TEST_ENV = { ProgramFiles: '/nonexistent-openchamber-test-program-files', SystemRoot: '/nonexistent-openchamber-test-windows' };

const ON_PATH = new Map([
  ['code.exe', 'C:\\Tools\\VS Code\\Code.exe'],
  ['wt.exe', 'C:\\Tools\\wt.exe'],
  ['powershell.exe', 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'],
]);

// A child-process runner that answers on a later turn of the event loop, the
// way execFile does, and records every program it was asked to run.
const createRunner = (calls, onPath = ON_PATH) => async (file, args) => {
  calls.push(file === 'where.exe' ? args[0] : file);
  await new Promise((resolve) => setImmediate(resolve));
  if (file === 'where.exe') {
    const resolved = onPath.get(args[0]);
    if (!resolved) throw Object.assign(new Error('not found'), { code: 1 });
    return { stdout: `${resolved}\r\n` };
  }
  return { stdout: '' };
};

const fakeIcon = (filePath) => ({ isEmpty: () => false, toDataURL: () => `data:icon,${filePath}` });

test('lists installed apps with icons from async lookups', async () => {
  const calls = [];
  const discovery = createWindowsAppDiscovery({
    run: createRunner(calls),
    getFileIcon: async (filePath) => fakeIcon(filePath),
    env: TEST_ENV,
  });

  const apps = await discovery.buildWindowsInstalledApps(['File Explorer', 'Terminal', 'Visual Studio Code', 'Cursor', 'Visual Studio Code']);

  assert.deepEqual(apps.map((app) => app.name), ['File Explorer', 'Terminal', 'Visual Studio Code']);
  assert.deepEqual(apps.map((app) => app.iconDataUrl), [
    'data:icon,explorer.exe',
    'data:icon,C:\\Tools\\wt.exe',
    'data:icon,C:\\Tools\\VS Code\\Code.exe',
  ]);
});

test('Open In finds and launches Antigravity and Antigravity IDE separately or together', async (t) => {
  const app = { appId: 'antigravity', appName: 'Antigravity', dir: 'antigravity' };
  const ide = { appId: 'antigravity-ide', appName: 'Antigravity IDE', dir: 'Antigravity IDE' };
  const onPath = new Map([['AntigravityIDE.exe', 'C:\\Tools\\AntigravityIDE.exe']]);
  for (const installed of [[app], [ide], [app, ide]]) {
    const local = await mkdtemp(path.join(os.tmpdir(), 'oc-apps-'));
    t.after(() => rm(local, { recursive: true, force: true }));
    const discovery = createWindowsAppDiscovery({
      run: createRunner([], onPath),
      getFileIcon: fakeIcon,
      env: { ...TEST_ENV, LOCALAPPDATA: local },
    });
    const executable = ({ dir, appName }) => path.join(local, 'Programs', dir, `${appName}.exe`);
    for (const product of installed) {
      const program = executable(product);
      await mkdir(path.dirname(program), { recursive: true });
      await writeFile(program, '');
    }
    const apps = await discovery.buildWindowsInstalledApps([app.appName, ide.appName]);
    assert.deepEqual(apps, installed.map((product) => ({
      name: product.appName, iconDataUrl: `data:icon,${executable(product)}`,
    })));
    for (const product of [app, ide]) {
      const { appName, appId } = product;
      const projectPath = 'C:\\my project';
      const specs = await discovery.buildWindowsOpenProjectSpecs({ appId, appName, projectPath });
      assert.deepEqual(specs, installed.includes(product) ? [{ program: executable(product), args: [projectPath] }] : []);
    }
  }
});

test('Open In finds Antigravity IDE on PATH with spaces in the executable name', async () => {
  const ideExecutable = 'C:\\Tools\\Antigravity IDE\\Antigravity IDE.exe';
  const onPath = new Map([...ON_PATH, ['Antigravity IDE.exe', ideExecutable]]);
  const calls = [];
  const discovery = createWindowsAppDiscovery({
    run: createRunner(calls, onPath),
    getFileIcon: fakeIcon,
    env: TEST_ENV,
  });
  const filePath = 'C:\\work\\a file.txt';
  const specs = await discovery.buildWindowsOpenFileSpecs({ appId: 'antigravity-ide', appName: 'Antigravity IDE', filePath });
  assert.deepEqual(specs, [{ program: ideExecutable, args: [filePath] }]);
  assert.deepEqual(calls, ['Antigravity IDE.exe']);
});

test('the PowerShell fallback opens a folder whose name PowerShell would expand', async () => {
  const discovery = createWindowsAppDiscovery({ run: createRunner([], ON_PATH), getFileIcon: fakeIcon, env: TEST_ENV });
  const specs = await discovery.buildWindowsOpenProjectSpecs({ appId: 'terminal', appName: 'Terminal', projectPath: "C:\\repos\\bob's Ann\u2019s $(app)" });
  const shell = specs.find((spec) => spec.args.includes('-Command'));
  assert.equal(shell.args.at(-1), "Set-Location -LiteralPath 'C:\\repos\\bob''s Ann\u2019\u2019s $(app)'");
});

test('scans that overlap ask PowerShell for Windows Terminal once', async () => {
  const calls = [];
  const discovery = createWindowsAppDiscovery({
    run: createRunner(calls),
    getFileIcon: async (filePath) => fakeIcon(filePath),
    env: TEST_ENV,
  });

  await Promise.all([
    discovery.buildWindowsInstalledApps(['Terminal']),
    discovery.buildWindowsInstalledApps(['Terminal']),
  ]);

  assert.equal(calls.filter((program) => program === ON_PATH.get('powershell.exe')).length, 1);
});

test('builds editor launch specs from the CLI, the executable and the app name', async () => {
  const discovery = createWindowsAppDiscovery({
    run: createRunner([]),
    getFileIcon: async (filePath) => fakeIcon(filePath),
    env: TEST_ENV,
  });

  const specs = await discovery.buildWindowsOpenFileSpecs({ filePath: 'C:\\work\\a.txt', appId: 'vscode', appName: 'Visual Studio Code' });

  assert.deepEqual(specs, [{ program: 'C:\\Tools\\VS Code\\Code.exe', args: ['C:\\work\\a.txt'] }]);
});
