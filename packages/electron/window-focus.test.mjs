import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { installNativeElectron } from './test-support/native-electron.mjs';

test('a focus request from a second window leaves that window in front', async (t) => {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'oc-focus-'));
  const cwd = process.cwd();
  const dataDirectory = process.env.OPENCHAMBER_DATA_DIR;
  const resourcesPath = Object.getOwnPropertyDescriptor(process, 'resourcesPath');
  const { electron, handlers, hooks } = installNativeElectron({ directory });
  t.after(() => {
    process.chdir(cwd);
    if (resourcesPath) Object.defineProperty(process, 'resourcesPath', resourcesPath);
    else delete process.resourcesPath;
    if (dataDirectory === undefined) delete process.env.OPENCHAMBER_DATA_DIR;
    else process.env.OPENCHAMBER_DATA_DIR = dataDirectory;
    hooks.deregister();
    delete globalThis.nativeElectronTestEdges;
    rmSync(directory, { recursive: true, force: true });
  });
  process.env.OPENCHAMBER_DATA_DIR = directory;
  Object.defineProperty(process, 'resourcesPath', { value: directory, configurable: true });
  await import('../web/scripts/register-server-sources.mjs');
  await import('./main.mjs');

  const first = new electron.BrowserWindow();
  const owner = new electron.BrowserWindow();
  await owner.loadURL('openchamber-ui://app/');
  let focused = first;
  owner.focus = () => { focused = owner; };
  // Model app.focus() bringing the first window forward on X11 and Windows.
  electron.app.focus = () => { if (process.platform !== 'darwin') focused = first; };
  const invoke = handlers.get('openchamber:invoke');
  await invoke({ sender: owner.webContents }, 'desktop_focus_window');
  assert.equal(focused, owner);
});
