import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { installNativeElectron } from './test-support/native-electron.mjs';
import { directSessionOptInFilePath } from './direct-session-opt-in.mjs';

const DIRECT_HOST = 'https://direct.example.test';
const OTHER_HOST = 'https://other.example.test/';

const directory = mkdtempSync(path.join(os.tmpdir(), 'oc-password-login-'));
const dataDirectory = process.env.OPENCHAMBER_DATA_DIR;
process.env.OPENCHAMBER_DATA_DIR = directory;
test.after(() => {
  rmSync(directory, { recursive: true, force: true });
  if (dataDirectory === undefined) delete process.env.OPENCHAMBER_DATA_DIR;
  else process.env.OPENCHAMBER_DATA_DIR = dataDirectory;
});

const calls = [];
let answer = async () => {
  throw new Error('unexpected fetch');
};
const fetch = async (url, init = {}) => {
  calls.push({ url: String(url), init });
  return answer(url, init);
};
const { handlers, hooks } = installNativeElectron({ directory, fetch });
await import('../web/scripts/register-server-sources.mjs');
const { createDesktopWindows } = await import('@openchamber/web/server/lib/nodes/windows.js');
await createDesktopWindows({ directory: path.join(directory, 'nodes') }).writeHosts([
  { id: 'host-direct', label: 'Direct', url: `${DIRECT_HOST}/`, serverId: 'server-direct' },
]);
writeFileSync(directSessionOptInFilePath(directory), JSON.stringify(['host-direct']));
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
}

const invoke = (command, args) => handlers.get('openchamber:invoke')({ sender: { getURL: () => 'openchamber-ui://app/' } }, command, args);

test('an opted-in direct host never sees the OpenChamber password through the shell login', async () => {
  calls.length = 0;
  const result = await invoke('desktop_remote_password_login', {
    url: DIRECT_HOST,
    password: 'fixture-password',
    trustDevice: false,
    requestHeaders: { 'X-Saved': 'saved-value' },
  });
  assert.equal(result, null);
  assert.deepEqual(calls, [], 'the direct host keeps the cookie-bearing renderer path');
});

test('the shell login refuses redirects on every other runtime', async () => {
  calls.length = 0;
  answer = async () => new Response(JSON.stringify({ error: 'invalid password' }), { status: 401, headers: { 'content-type': 'application/json' } });
  const result = await invoke('desktop_remote_password_login', {
    url: OTHER_HOST,
    password: 'fixture-password',
    trustDevice: false,
    requestHeaders: {},
  });
  assert.deepEqual(result, { ok: false, status: 401 });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.redirect, 'error', 'a proxy redirect target can never receive the password body or saved headers');
  assert.equal(calls[0].url, `${OTHER_HOST}auth/session`);
});
