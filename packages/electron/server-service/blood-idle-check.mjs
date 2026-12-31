import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import { launchBloodChild } from '../../server-blood/host/controller.mjs';
import { planQuitUpdate } from '../auto-update.mjs';
import { startDesktopBlood, withDesktopWork } from './blood.mjs';

// Use a disposable home and private loopback, like blood-check.mjs.
assert.equal(os.homedir(), '/home/desktop-check');
assert.deepEqual(Object.keys(os.networkInterfaces()), ['lo']);
const resourcesPath = '/home/desktop/resources';
const bloodRoot = `${resourcesPath}/openchamber-native`;
const token = () => `oc_client_desktop_${randomBytes(32).toString('base64url')}`;
const release = { downloaded: true };
const check = async (server, state, count) => {
  assert.deepEqual(await server.getUpdateIdleStatus(), { state });
  assert.equal(await server.getWorkingSessions(), count);
  const plan = await planQuitUpdate({ release, keepRunning: true, server });
  assert.equal(plan, state === 'idle' ? 'install' : 'defer');
  console.log({ state, count, plan });
};

for (const service of [false, true]) {
  const root = mkdtempSync(`${os.homedir()}/app-`);
  const directory = `${root}/project`;
  mkdirSync(directory);
  mkdirSync(`${root}/profile`, { mode: 0o700 });
  let bearer = token();
  const server = await startDesktopBlood({
    resourcesPath, bloodRoot, packaged: true, appVersion: 'verify',
    settingsPath: `${root}/profile/settings.json`, opencodeCwd: directory, userDataDir: root,
  }, {
    host: '127.0.0.1', desktopClientToken: bearer, service, onDesktopNotification() {},
  });
  try {
    console.log(service ? 'service' : 'embedded');
    await check(server, 'idle', 0);
    if (service) {
      bearer = token();
      await server.trustDesktopClientToken(bearer);
      await check(server, 'idle', 0);
    }
    const base = `http://127.0.0.1:${server.getPort()}`;
    const headers = { authorization: `Bearer ${bearer}`, 'content-type': 'application/json' };
    const response = await fetch(`${base}/api/terminal/create`, {
      method: 'POST', headers, body: JSON.stringify({ cwd: directory, mode: 'command', command: 'sleep 25' }),
    });
    assert.ok(response.ok);
    const { sessionId } = await response.json();
    await check(server, 'busy', 0);
    assert.ok((await fetch(`${base}/api/terminal/${sessionId}`, { method: 'DELETE', headers })).ok);
    await check(server, 'idle', 0);
  } finally {
    await server.stop();
    rmSync(root, { force: true, recursive: true });
  }
  await check(server, 'unknown', null);
}

// Control Core's answers while exercising the real Blood work reader.
const routes = { '/session/active': {}, '/permission/request': [], '/form': [], '/experimental/job': [] };
const core = createServer((req, res) => {
  const route = req.url.split('?')[0].replace(/^\/api\//, '/');
  res.writeHead(Object.hasOwn(routes, route) ? 200 : 404, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ data: routes[route] }));
});
core.listen(0, '127.0.0.1');
await once(core, 'listening');
mkdirSync('/tmp/opencode', { recursive: true });
const home = mkdtempSync('/tmp/opencode/oc-idle-');
const directory = `${home}/project`;
mkdirSync(directory, { mode: 0o700 });
mkdirSync(`${home}/dist`, { mode: 0o700 });
const profile = mkdtempSync('/tmp/opencode/oc-profile-');
const bearer = token();
try {
  const child = await launchBloodChild({ directory, binary: `${bloodRoot}/libexec/server` }, {}, () => ({
    HOME: home, PATH: '/usr/bin:/bin', LD_LIBRARY_PATH: `${bloodRoot}/lib`,
    OPENCHAMBER_LOCAL_DIRECTORY: directory, OPENCHAMBER_LOCAL_DIST: `${home}/dist`,
    OPENCHAMBER_LOCAL_PROFILE: profile, OPENCHAMBER_LOCAL_TOKEN: bearer,
    OPENCHAMBER_LOCAL_DISPOSABLE_OPENCODE: '1', OPENCHAMBER_LOCAL_OPENCODE_PORT: String(core.address().port),
    OPENCHAMBER_LOCAL_OPENCODE_AUTHORIZATION: `Basic ${randomBytes(12).toString('hex')}`,
  }));
  const server = withDesktopWork(child, bearer);
  try {
    routes['/session/active'] = { ses_a: {} };
    await check(server, 'busy', 1);
    routes['/session/active'] = {};
    routes['/experimental/job'] = [{}];
    await check(server, 'unknown', null);
    routes['/experimental/job'] = [];
    await check(server, 'idle', 0);
    const items = `http://127.0.0.1:${server.getPort()}/api/message-queue/sessions/ses_queue/items`;
    const headers = { authorization: `Bearer ${bearer}`, 'content-type': 'application/json' };
    const item = { content: 'Queued message', sendConfig: { providerID: 'local', modelID: 'fixture' } };
    const queued = await fetch(items, { method: 'POST', headers, body: JSON.stringify({ directory, item }) });
    assert.ok(queued.ok, `queue returned ${queued.status}`);
    const { itemId } = await queued.json();
    await check(server, 'busy', 0);
    const taken = await fetch(`${items}/${itemId}/take`, { method: 'POST', headers, body: '{}' });
    assert.ok(taken.ok);
    await check(server, 'idle', 0);
  } finally {
    await server.stop();
  }
} finally {
  core.close();
  for (const root of [home, profile]) rmSync(root, { force: true, recursive: true });
}
