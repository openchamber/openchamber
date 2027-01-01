import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { desktopBloodRoot, startDesktopBlood } from './blood.mjs';
import { createServiceConnection } from './client.mjs';
import { buildServiceLaunchEnv, launchKeyFor } from './launch.mjs';
import { probeRunningService } from './probe.mjs';
import { planQuitUpdate } from '../auto-update.mjs';

const installed = process.argv[2] === '--installed';
const home = os.homedir();
if (installed) {
  assert.ok(process.versions.electron && path.basename(home).startsWith('.desktop-smoke-'));
} else {
  assert.equal(home, '/home/desktop-check');
  assert.deepEqual(Object.keys(os.networkInterfaces()), ['lo']);
}
const resourcesPath = installed ? fs.realpathSync(process.argv[3]) : '/resources';
const bundle = path.join(resourcesPath, 'app.asar');
const serviceEntry = installed ? path.join(bundle, 'dist-bundle', 'service.mjs')
  : process.argv[2] || 'packages/electron/server-service/service.mjs';
const bloodRoot = desktopBloodRoot({ packaged: true, resourcesPath });
assert.equal(bloodRoot, path.join(resourcesPath, 'openchamber-native'));
assert.equal(desktopBloodRoot({ packaged: false }, {}), null);
assert.equal(desktopBloodRoot({ packaged: false }, { OPENCHAMBER_DESKTOP_BLOOD_ROOT: bloodRoot }), bloodRoot);
const profile = path.join(home, installed ? 'service-profile' : 'profile');
if (installed) fs.mkdirSync(profile, { mode: 0o700 });
const launch = {
  userDataDir: path.join(home, 'app'), settingsPath: path.join(profile, 'settings.json'),
  resourcesPath, bloodRoot, opencodeCwd: installed ? path.join(home, 'project') : home,
  appVersion: installed ? JSON.parse(fs.readFileSync(path.join(bundle, 'package.json'))).version : '1.0.0',
  buildId: 'test', distDir: path.join(bloodRoot, 'dist'), registryId: 'test', packaged: true,
};
const config = { bindHost: '127.0.0.1', uiPassword: randomBytes(32).toString('base64url'), lanActive: false };
let launchKey = launchKeyFor(launch.settingsPath, config, launch);
assert.notEqual(launchKey, launchKeyFor(launch.settingsPath, config));
const token = () => `oc_client_desktop_${randomBytes(32).toString('base64url')}`;
const first = token();
const second = token();
const check = async (port, bearer, status) => {
  const base = `http://127.0.0.1:${port}`;
  assert.equal((await (await fetch(`${base}/health`)).json()).runtime, 'desktop');
  const headers = { origin: 'openchamber-ui://app', authorization: `Bearer ${bearer}` };
  const response = await fetch(`${base}/api/config/settings`, { headers });
  assert.equal(response.status, status);
  if (status === 200) assert.equal(response.headers.get('access-control-allow-origin'), headers.origin);
  await response.arrayBuffer();
};
const options = { host: config.bindHost, port: 0, desktopClientToken: first };
await assert.rejects(startDesktopBlood(launch, { ...options, host: '0.0.0.0', uiPassword: config.uiPassword }), /opt-in/);
await assert.rejects(startDesktopBlood(launch, { ...options, host: '0.0.0.0', lanActive: true }), /password/);
await assert.rejects(startDesktopBlood(launch, { ...options, desktopClientToken: 'invalid' }), /token/);
if (!installed) {
  const pending = new AbortController();
  const starting = startDesktopBlood(launch, { ...options, signal: pending.signal });
  pending.abort();
  await assert.rejects(starting, { name: 'AbortError' });
  const embedded = await startDesktopBlood(launch, options);
  try {
    await check(embedded.getPort(), first, 200);
    await check(embedded.getPort(), second, 401);
  } finally {
    await embedded.stop();
  }
}

let child;
let closed;
fs.writeFileSync(launch.settingsPath, JSON.stringify({ desktopUiPassword: config.uiPassword }), { mode: 0o600 });
const windows = process.platform === 'win32';
// One listing of everything. A question per process starts PowerShell again and again, and a busy Windows takes long over each.
const processes = () => (windows
  ? execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    'Get-CimInstance Win32_Process -ErrorAction Stop | ForEach-Object { "$($_.ProcessId) $($_.ParentProcessId) R" }'],
  { windowsHide: true, encoding: 'utf8', timeout: 60000 })
  : execFileSync('ps', ['-A', '-o', 'pid=,ppid=,stat='], { encoding: 'utf8' }))
  .trim().split(/\r?\n/).map(line => line.trim().split(/\s+/));
const childrenOf = pid => processes().filter(([, parent]) => parent === String(pid)).map(([id]) => id);
const nativePid = () => {
  const children = childrenOf(child.pid);
  assert.equal(children.length, 1);
  assert.match(children[0], /^\d+$/);
  return children[0];
};
async function assertExited(pid) {
  const alive = () => {
    if (!windows) return processes().some(([id, , state]) => id === pid && !state.startsWith('Z'));
    try {
      process.kill(Number(pid), 0);
      return true;
    } catch (error) {
      assert.equal(error.code, 'ESRCH');
      return false;
    }
  };
  const deadline = Date.now() + 10000;
  while (alive() && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 50));
  assert.equal(alive(), false, `Blood process ${pid} survived its service`);
}
async function notifications(base, headers) {
  const response = await fetch(`${base}/api/notifications/stream`, { headers, signal: AbortSignal.timeout(15000) });
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /text\/event-stream/);
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  assert.match((await reader.read()).value, /notification-stream-ready/);
  return reader;
}
const deliveries = [];
async function desktopSocket(base, route, key, allowed) {
  const url = `${base.replace('http:', 'ws:')}/api/${route}/ws?oc_url_token=${encodeURIComponent(key)}`;
  const socket = new WebSocket(url, { headers: { origin: 'openchamber-ui://app' } });
  const signal = AbortSignal.timeout(5000);
  const [event] = await Promise.race([once(socket, 'open', { signal }), once(socket, 'error', { signal })]);
  assert.equal(event.type, allowed ? 'open' : 'error', route);
  return socket;
}
const connect = (window) => createServiceConnection({
  userDataDir: launch.userDataDir, buildId: launch.buildId, launchKey, log: console,
  handlers: {}, onNotification: (payload) => deliveries.push({ window, payload }),
  spawnService: async () => {
    // The service before this one closes its channel and then ends, so its exit can arrive a moment later.
    if (child) assert.deepEqual(await closed, [0, null], 'The service before this one did not end cleanly');
    child = spawn(process.execPath, [...process.execArgv, serviceEntry], {
      env: buildServiceLaunchEnv(process.env, launch), stdio: 'inherit', windowsHide: true,
    });
    closed = once(child, 'close');
    return child;
  },
});
let connection = connect('login');
launch.loginAgent = true;
try {
  const login = await connection.connectOrStart();
  await check(login.port, first, 401);
  const loginPid = nativePid();
  connection.detach();
  launch.loginAgent = false;
  connection = connect('first window after login');
  const attached = await connection.connectOrStart({ bloodToken: first });
  assert.equal(attached.pid, login.pid);
  assert.equal(nativePid(), loginPid);
  await check(attached.port, first, 200);
  connection.detach();
  const previousClosed = closed;
  launch.buildId = 'updated';
  connection = connect('service update');
  const updated = await connection.connectOrStart({ bloodToken: second });
  assert.deepEqual(await previousClosed, [0, null]);
  await assertExited(loginPid);
  assert.notEqual(updated.pid, login.pid);
  assert.equal(updated.port, login.port);
  await check(updated.port, first, 401);
  await check(updated.port, second, 200);
  await connection.requestShutdown();
  assert.deepEqual(await closed, [0, null]);
  console.log('Login started Blood without a window. An updated build replaced the service on the saved port.');
} finally {
  connection.detach();
  if (child && child.exitCode === null) child.kill();
  await closed;
}
child = null;
connection = connect('initial');
let previous;
try {
  const info = await connection.connectOrStart({ bloodToken: first });
  await check(info.port, first, 200);
  const pid = nativePid();
  const base = `http://127.0.0.1:${info.port}`;
  const login = await fetch(`${base}/auth/session`, {
    method: 'POST', headers: { 'content-type': 'application/json', origin: base, 'sec-fetch-site': 'same-origin' },
    body: JSON.stringify({ password: config.uiPassword }),
  });
  assert.equal(login.status, 200);
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const routes = ['terminal', 'dictation'];
  const browserGrant = await fetch(`${base}/auth/url-token`, {
    method: 'POST', headers: { cookie, origin: base, 'sec-fetch-site': 'same-origin' },
  });
  assert.equal(browserGrant.status, 200);
  const browserKey = (await browserGrant.json()).token;
  // A signed-in browser's URL key opens sockets from the packaged app's origin,
  // as it did on the Node server. A key nobody issued opens nothing.
  for (const route of routes) {
    (await desktopSocket(base, route, browserKey, true)).close();
    await desktopSocket(base, route, 'not-issued', false);
  }
  const independent = await notifications(base, { cookie, 'sec-fetch-site': 'same-origin' });
  const old = await notifications(base, { authorization: `Bearer ${first}` });
  const revoked = old.read().then(({ done }) => done, (error) => error.name === 'TypeError');
  const issued = await fetch(`${base}/auth/url-token`, {
    method: 'POST', headers: { authorization: `Bearer ${first}`, 'content-type': 'application/json' }, body: '{}',
  });
  assert.equal(issued.status, 200);
  const key = (await issued.json()).token;
  const keyed = `${base}/api/notifications/stream?oc_url_token=${key}`;
  const sockets = await Promise.all(routes.map(route => desktopSocket(base, route, key, true)));
  const retired = sockets.map(socket => once(socket, 'close', { signal: AbortSignal.timeout(15000) }));
  const original = await fetch(keyed);
  assert.equal(original.status, 200);
  await original.body.cancel();
  await assert.rejects(connection.trustClientToken('invalid'), /token/);
  connection.detach();
  await check(info.port, first, 200);
  connection = connect('warm');
  const warm = await connection.connectOrStart({ bloodToken: first });
  assert.equal(warm.generation, info.generation);
  await check(warm.port, first, 200);
  previous = connection;
  connection = connect('replacement');
  const next = await connection.connectOrStart({ bloodToken: second });
  assert.equal(next.pid, info.pid);
  assert.equal(next.port, info.port);
  assert.equal(nativePid(), pid);
  let observed = await probeRunningService(launch);
  // Its OpenCode starts after the server already takes requests.
  for (let i = 0; i < 100 && observed.workingSessions === null; i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 200));
    observed = await probeRunningService(launch);
  }
  assert.equal(observed.survivesRelaunch, true);
  if (fs.existsSync(path.join(resourcesPath, 'opencode-server', 'serve.mjs'))) {
    assert.equal(observed.workingSessions, 0);
    assert.equal(await planQuitUpdate({ release: { downloaded: true }, keepRunning: true, server: connection }), 'install');
    console.log('The rotated service confirmed idle through IPC and allowed the pending update.');
  }
  await check(next.port, first, 401);
  await check(next.port, second, 200);
  assert.equal((await fetch(keyed)).status, 401);
  await Promise.all(retired);
  for (const route of routes) await desktopSocket(base, route, key, false);
  console.log('Both desktop sockets closed and the old URL grant was refused after window replacement.');
  const emit = (bearer) => fetch(`${base}/api/notifications/emit`, {
    method: 'POST', headers: { authorization: `Bearer ${bearer}`, 'content-type': 'application/json' },
    body: JSON.stringify({ title: 'After rotation' }),
  });
  assert.equal((await emit(first)).status, 401);
  assert.equal((await emit(second)).status, 200);
  const received = (await independent.read()).value;
  assert.match(received, /After rotation/);
  assert.match(received, /"desktopNotificationDelivered":true/);
  const deadline = Date.now() + 5000;
  while (!deliveries.length && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(await previous.setHostState({ focused: true }), false);
  assert.equal(await connection.setHostState({ focused: false }), true);
  assert.deepEqual(deliveries, [{ window: 'replacement', payload: {
    title: 'After rotation', kind: 'plugin', requireHidden: true, showWhenFocused: false,
  } }]);
  assert.equal(await revoked, true);
  await independent.cancel();
  const saved = await fetch(`${base}/api/config/settings?surface=desktop`, {
    method: 'PUT',
    headers: { authorization: `Bearer ${second}`, origin: 'openchamber-ui://app', 'content-type': 'application/json' },
    body: JSON.stringify({ desktopLanAccessEnabled: true, desktopUiPassword: ` ${config.uiPassword} ` }),
  });
  assert.equal(saved.status, 200);
  const settings = await saved.json();
  assert.equal(settings.hasDesktopUiPassword, true);
  assert.equal(settings.desktopUiPassword, undefined);
  assert.equal(settings.desktopLanAccessEnabled, true);
  assert.equal(settings.desktopLanAccessActive, false);
  assert.ok(!fs.readFileSync(path.join(profile, 'preferences.json'), 'utf8').includes(config.uiPassword));
  console.log('Blood PID unchanged. Only the replacement received the native notice. Independent SSE marked it delivered. Old bearer stream closed.');
  assert.equal(JSON.parse(fs.readFileSync(launch.settingsPath)).desktopLocalPort, info.port);
  const workers = childrenOf(pid);
  await connection.requestShutdown();
  assert.deepEqual(await closed, [0, null]);
  await Promise.all([pid, ...workers].map(assertExited));
  await assert.rejects(fetch(`http://127.0.0.1:${info.port}/health`));
} finally {
  previous?.detach();
  connection.detach();
  if (child && child.exitCode === null) child.kill();
  await closed;
}

if (!installed && os.networkInterfaces().lo.some(({ address }) => address === '192.168.53.4')) {
  const saved = JSON.parse(fs.readFileSync(launch.settingsPath));
  assert.equal(saved.desktopLanAccessEnabled, true);
  assert.ok(saved.desktopUiPassword === config.uiPassword);
  const base = `http://192.168.53.4:${saved.desktopLocalPort}`;
  let cookie;
  for (const phase of ['LAN', 'restart', 'enterprise', 'missing password']) {
    const lanActive = phase === 'LAN' || phase === 'restart';
    const uiPassword = phase === 'missing password' ? null : config.uiPassword;
    if (!uiPassword) {
      delete saved.desktopUiPassword;
      fs.writeFileSync(launch.settingsPath, JSON.stringify(saved));
    }
    process.env.OPENCHAMBER_ENTERPRISE_MODE = phase === 'enterprise' ? '1' : '0';
    const lanBlockedReason = lanActive ? null : phase === 'enterprise' ? 'enterprise-mode' : 'missing-password';
    launchKey = launchKeyFor(launch.settingsPath, { bindHost: lanActive ? '0.0.0.0' : '127.0.0.1', lanActive, uiPassword, lanBlockedReason }, launch);
    child = null;
    connection = connect(phase);
    try {
      const info = await connection.connectOrStart({ bloodToken: first });
      assert.equal(info.port, saved.desktopLocalPort);
      await check(info.port, first, 200);
      const state = await (await fetch(`http://127.0.0.1:${info.port}/api/config/settings`, {
        headers: { authorization: `Bearer ${first}`, origin: 'openchamber-ui://app' },
      })).json();
      assert.equal(state.desktopLanAccessActive, lanActive);
      assert.equal(state.desktopLanAccessBlockedReason, lanBlockedReason);
      if (lanActive) {
        assert.equal((await fetch(`${base}/`)).status, 200);
        assert.equal((await fetch(`${base}/api/config/settings`)).status, 401);
        const login = (origin, password) => fetch(`${base}/auth/session`, {
          method: 'POST', headers: { 'content-type': 'application/json', origin }, body: JSON.stringify({ password }),
        });
        assert.equal((await login('http://other.invalid', uiPassword)).status, 403);
        if (!cookie) {
          const response = await login(base, uiPassword);
          assert.equal(response.status, 200);
          cookie = response.headers.get('set-cookie').split(';')[0];
          assert.equal((await login(base, 'incorrect')).status, 401);
        }
        const headers = { cookie, referer: `${base}/` };
        assert.equal((await fetch(`${base}/api/config/settings`, { headers })).status, 200);
        assert.equal((await fetch(`${base}/api/config/settings`, {
          method: 'PUT', headers: { ...headers, origin: base, 'content-type': 'application/json' },
          body: JSON.stringify({ desktopUiPassword: '' }),
        })).status, 403);
        if (phase === 'restart') {
          assert.equal((await fetch(`${base}/auth/logout`, { method: 'POST', headers: { cookie, origin: base } })).status, 200);
          assert.equal((await fetch(`${base}/api/config/settings`, { headers })).status, 401);
        }
      } else {
        await assert.rejects(fetch(`${base}/health`));
      }
      await connection.requestShutdown();
      assert.deepEqual(await closed, [0, null]);
      console.log(`${phase}: port ${info.port}, LAN ${lanActive ? 'authenticated' : 'unreachable'}`);
    } finally {
      connection.detach();
      if (child && child.exitCode === null) child.kill();
      await closed;
    }
  }
}

fs.writeFileSync(launch.settingsPath, JSON.stringify({ desktopUiPassword: config.uiPassword }), { mode: 0o600 });
launchKey = launchKeyFor(launch.settingsPath, config, launch);
child = null;
connection = connect('service loss');
try {
  const info = await connection.connectOrStart({ bloodToken: second });
  await check(info.port, second, 200);
  const pid = nativePid();
  const workers = childrenOf(pid);
  connection.detach();
  assert.ok(child.kill('SIGKILL'));
  const [code, signal] = await closed;
  if (windows) assert.ok(signal === 'SIGKILL' || code > 0);
  else assert.equal(signal, 'SIGKILL');
  await Promise.all([pid, ...workers].map(assertExited));
  await assert.rejects(fetch(`http://127.0.0.1:${info.port}/health`));
  console.log('Blood exited when its desktop parent disappeared.');
} finally {
  connection.detach();
  if (child && child.exitCode === null && child.signalCode === null) child.kill();
  await closed;
}
