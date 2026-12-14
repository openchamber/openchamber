import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { installNativeElectron } from './test-support/native-electron.mjs';
import { directSessionOptInFilePath } from './direct-session-opt-in.mjs';

const HOST_ORIGIN = 'https://direct.example.test';
const SERVER_ID = 'server-direct-8152';
const VERSION_ENVELOPE = {
  status: 'ok',
  openchamberVersion: '2.10.0',
  compatibility: { capabilities: ['api.runtime-url.v1'], apiVersion: 1, minClientApiVersion: 1 },
};

const directory = mkdtempSync(path.join(os.tmpdir(), 'oc-direct-startup-'));
const dataDirectory = process.env.OPENCHAMBER_DATA_DIR;
process.env.OPENCHAMBER_DATA_DIR = directory;
process.env.OPENCHAMBER_ELECTRON_DEV = '1';
process.env.OPENCHAMBER_ELECTRON_USE_BUNDLED_UI = '1';
process.env.OPENCHAMBER_SKIP_LOCAL_SERVER = '1';
process.env.OPENCHAMBER_SERVER_URL = '';
process.env.SHELL = '/bin/false';

const host = {
  id: 'host-direct',
  label: 'Direct',
  url: `${HOST_ORIGIN}/`,
  apiUrl: `${HOST_ORIGIN}/`,
  serverId: SERVER_ID,
  clientToken: 'oc_client_saved',
  requestHeaders: { 'X-Saved-Header': 'saved-value' },
};
writeFileSync(path.join(directory, 'settings.json'), JSON.stringify({
  desktopDefaultHostId: host.id,
  desktopHosts: [host],
  desktopLocalClientToken: 'local-token',
}));
writeFileSync(directSessionOptInFilePath(directory), JSON.stringify([host.id]));

const calls = [];
const json = (payload, status = 200) => new Response(JSON.stringify(payload), { status, headers: { 'content-type': 'application/json' } });
const answer = (url) => {
  const pathname = new URL(url).pathname;
  if (pathname.endsWith('/health')) return json({ status: 'ok', serverId: SERVER_ID });
  if (pathname.endsWith('/api/version')) return json(VERSION_ENVELOPE);
  if (pathname.endsWith('/auth/session')) return json({ status: 'ok' });
  return json(VERSION_ENVELOPE);
};
const fetch = async (url, init = {}) => {
  calls.push({ url: String(url), init, transport: 'app' });
  return answer(url);
};
const { app, windows, electron, hooks } = installNativeElectron({
  directory,
  fetch,
  app: { whenReady: () => Promise.resolve() },
});
electron.session.defaultSession.fetch = async (url, init = {}) => {
  calls.push({ url: String(url), init, transport: 'direct-partition' });
  return answer(url);
};
await import('../web/scripts/register-server-sources.mjs');
const cwd = process.cwd();
const resourcesPath = Object.getOwnPropertyDescriptor(process, 'resourcesPath');
Object.defineProperty(process, 'resourcesPath', { value: directory, configurable: true });
const waitForWindow = async () => {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    const window = windows.find((entry) => !entry.isDestroyed() && entry.url === 'openchamber-ui://app/index.html');
    if (window) return window;
    await new Promise((resolve) => setImmediate(resolve));
  }
  throw new Error('the main window did not load');
};
try {
  await import('./main.mjs');
  await waitForWindow();
  for (const entry of windows) entry.destroyed = true;
  await Promise.all(app.listeners('activate').map((listener) => listener()));
  const mainWindow = windows.at(-1);
  const runtime = new Map(mainWindow.options.webPreferences.additionalArguments.map((arg) => {
    const separator = arg.indexOf('=');
    return [arg.slice(0, separator), arg.slice(separator + 1)];
  }));

  test('the startup probe reaches a proxy-authenticated direct host through its own session', () => {
    const hostCalls = calls.filter((call) => call.url.startsWith(HOST_ORIGIN));
    assert.deepEqual(
      hostCalls.slice(0, 3).map((call) => new URL(call.url).pathname),
      ['/health', '/api/version', '/auth/session'],
    );
    assert.ok(hostCalls.every((call) => call.transport === 'direct-partition'), 'the app session never probes the direct host');
    assert.equal(runtime.get('--openchamber-api-base-url'), `${HOST_ORIGIN}/`);
    assert.equal(runtime.get('--openchamber-client-token'), host.clientToken);
  });

  test('the probe checks the pinned identity before any saved credential is sent', () => {
    const hostCalls = calls.filter((call) => call.url.startsWith(HOST_ORIGIN));
    const [health, version] = hostCalls;
    assert.equal(new URL(health.url).pathname, '/health');
    assert.equal(health.init.headers.Authorization, undefined);
    assert.equal(health.init.headers['X-Saved-Header'], undefined);
    assert.equal(version.init.headers.Authorization, `Bearer ${host.clientToken}`);
    assert.equal(version.init.headers['X-Saved-Header'], 'saved-value');
  });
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
