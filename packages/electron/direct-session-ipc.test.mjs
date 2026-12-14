import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { installNativeElectron } from './test-support/native-electron.mjs';

const directory = mkdtempSync(path.join(os.tmpdir(), 'oc-direct-ipc-'));
const dataDirectory = process.env.OPENCHAMBER_DATA_DIR;
process.env.OPENCHAMBER_DATA_DIR = directory;
const { electron, hooks } = installNativeElectron({ directory });
await import('../web/scripts/register-server-sources.mjs');
const cwd = process.cwd();
const resourcesPath = Object.getOwnPropertyDescriptor(process, 'resourcesPath');
Object.defineProperty(process, 'resourcesPath', { value: directory, configurable: true });
try {
  await import('./main.mjs');
} finally {
  process.chdir(cwd);
  if (resourcesPath) Object.defineProperty(process, 'resourcesPath', resourcesPath);
  else delete process.resourcesPath;
  hooks.deregister();
  delete globalThis.nativeElectronTestEdges;
  rmSync(directory, { recursive: true, force: true });
  if (dataDirectory === undefined) delete process.env.OPENCHAMBER_DATA_DIR;
  else process.env.OPENCHAMBER_DATA_DIR = dataDirectory;
}

const ipcMain = electron.ipcMain;

test('production main answers every direct-session capability channel once', () => {
  for (const channel of ['openchamber:direct-asset-url', 'openchamber:direct-document-url', 'openchamber:direct-socket-ipc']) {
    assert.equal(ipcMain.listenerCount(channel), 1, `${channel} has exactly the production listener`);
  }
});

test('the asset channel answers a refused mint instead of leaving the renderer hanging', () => {
  const event = {
    senderFrame: { parent: null, url: 'https://elsewhere.example/page' },
    sender: { id: 1, session: {}, getURL: () => 'https://elsewhere.example/page' },
  };
  ipcMain.emit('openchamber:direct-asset-url', event, 'https://host.example/a/api/fs/raw?path=/repo/picture.png');
  assert.ok(Object.hasOwn(event, 'returnValue'), 'the synchronous channel got an answer');
  assert.equal(event.returnValue, null, 'an untrusted sender mints nothing');
});
