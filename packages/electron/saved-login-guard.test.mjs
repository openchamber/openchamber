import assert from 'node:assert/strict';
import childProcess, { spawnSync } from 'node:child_process';
import { EventEmitter, once } from 'node:events';
import fs, { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { syncBuiltinESMExports } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { installNativeElectron } from './test-support/native-electron.mjs';

const scenario = process.env.OPENCHAMBER_SAVED_LOGIN_TEST;

if (!scenario) {
  for (const [name, mode] of [
    ['the right machine signs in at startup', 'start-right'],
    ['a machine that took the address before startup gets no saved login', 'start-taken'],
    ['a machine that answers late at startup still gets its login', 'start-slow'],
    ['a machine that takes the address of an open window gets no saved login, and the right one signs in again', 'open-taken'],
    ['a server that changed its identity gets no saved login', 'open-renamed'],
    ['a restarting machine gets its login once it answers', 'open-restarting'],
    ['new windows, mini chats, updates and probes keep the login from another machine', 'switch-taken'],
    ['switching to the right machine sends its own login', 'switch-right'],
    ['a sign-in with a password leaves the saved gateway headers behind at another machine, and a new pairing gets through', 'password'],
    ['two machines at one address each get only their own login', 'shared-address'],
    ['a gateway that hides the machine gets its header, never the token, before the machine names itself', 'gateway'],
    ['a machine saved without an identity signs in as before', 'old-entry'],
    ['background notifications keep the login from another machine and resume with the right one', 'notifications'],
    ['background notifications of a machine paired over Relay keep the login from whoever took its direct address', 'notifications-relay'],
  ]) {
    test(name, () => {
      const directory = mkdtempSync(path.join(os.tmpdir(), 'oc-saved-login-'));
      try {
        const result = spawnSync(process.execPath, [
          '--conditions=openchamber-source',
          '--import', fileURLToPath(new URL('../host-shared/register-sources.mjs', import.meta.url)),
          fileURLToPath(import.meta.url),
        ], {
          env: { ...process.env, OPENCHAMBER_SAVED_LOGIN_TEST: mode, OPENCHAMBER_DATA_DIR: directory },
          encoding: 'utf8',
          timeout: 90_000,
          killSignal: 'SIGKILL',
          windowsHide: true,
        });
        assert.equal(result.status, 0, result.stderr || result.stdout || String(result.error));
      } finally {
        rmSync(directory, { recursive: true, force: true });
      }
    });
  }
} else {
  process.on('unhandledRejection', (error) => {
    console.error(error);
    process.exit(1);
  });
  const directory = process.env.OPENCHAMBER_DATA_DIR;
  process.resourcesPath = directory;
  Object.assign(process.env, {
    OPENCHAMBER_SKIP_LOCAL_SERVER: '1', OPENCHAMBER_SERVER_URL: '', OPENCHAMBER_ELECTRON_DEV: '1',
    OPENCHAMBER_ELECTRON_USE_BUNDLED_UI: '1', SHELL: '/bin/nu',
  });
  delete process.env.OPENCHAMBER_ELECTRON_USE_PACKAGED_UI;

  const arrived = [];
  const events = new Set();
  const asked = { count: 0, enough: Infinity, reached: Promise.withResolvers() };
  const shownOnce = new Map();
  const whenShown = (body) => {
    if (!shownOnce.has(body)) shownOnce.set(body, Promise.withResolvers());
    return shownOnce.get(body);
  };
  let streamOpen = Promise.withResolvers();
  let port = 0;
  let current = null;
  const serve = async (machine, { healthDelayMs = 0, gated = false, healthStatus = 200 } = {}) => {
    if (current) {
      current.closeAllConnections();
      current.close();
      await once(current, 'close');
    }
    if (!machine) {
      current = null;
      return;
    }
    const note = (request) => {
      const login = [
        request.headers.authorization, request.headers.cookie && `cookie ${request.headers.cookie}`,
        request.headers['x-gate'] && `gate ${request.headers['x-gate']}`,
        new URL(request.url, 'http://x').searchParams.get('oc_url_token') && 'url-token',
      ].filter(Boolean);
      for (const item of login) arrived.push(`${item} -> ${machine} ${request.url.split('?')[0]}`);
      assert.equal(request.headers['x-openchamber-identity-check'], undefined);
    };
    current = http.createServer(async (request, response) => {
      note(request);
      response.setHeader('content-type', 'application/json');
      response.setHeader('connection', 'close');
      if (gated && !request.headers['x-gate']) {
        response.statusCode = 403;
        response.end('{}');
        return;
      }
      if (['/health', '/api/notifications/stream'].includes(request.url)) {
        asked.count += 1;
        if (asked.count >= asked.enough || (asked.enough < Infinity && request.url !== '/health')) asked.reached.resolve();
      }
      if (request.url === '/api/notifications/stream') {
        response.setHeader('content-type', 'text/event-stream');
        response.write(`data: ${JSON.stringify({ type: 'openchamber:notification-stream-ready' })}\n\n`);
        events.add(response);
        streamOpen.resolve();
        response.on('close', () => events.delete(response));
        return;
      }
      if (request.url === '/health') {
        await delay(healthDelayMs);
        response.statusCode = healthStatus;
        response.end(JSON.stringify({ serverId: machine }));
        return;
      }
      response.end(JSON.stringify(request.url === '/api/version'
        ? { status: 'ok', openchamberVersion: '2.7.2', compatibility: { apiVersion: 1, minClientApiVersion: 1, capabilities: ['api.runtime-url.v1'] } }
        : { success: true, clientToken: 'issued', serverId: machine }));
    });
    current.on('upgrade', (request, socket) => {
      note(request);
      socket.destroy();
    });
    current.listen(port, '127.0.0.1');
    await once(current, 'listening');
    port = current.address().port;
  };

  await serve(scenario === 'start-taken' ? 'server-b' : 'server-a', { healthDelayMs: scenario === 'start-slow' ? 2_500 : 0, gated: scenario === 'gateway' });
  const address = `http://127.0.0.1:${port}`;
  const saved = (id, extra) => ({ id, label: id, url: address, apiUrl: address, clientToken: `token-${id}`, ...extra });
  const hosts = {
    'shared-address': [saved('a', { serverId: 'server-a' }), saved('b', { serverId: 'server-b' }), saved('old')],
    'old-entry': [saved('a')],
    'notifications-relay': [saved('a', { relay: {
      relayUrl: 'wss://relay.invalid/ws', serverId: 'server-a',
      hostEncPubJwk: { kty: 'EC', crv: 'P-256', x: 'f83OJ3D2xF1Bg8vub9tLe1gHMzV76e8Tus9uPHvRVEU', y: 'x_FEzRu9m36HLN_tue659LNpXW6pCyStikYjKIWI5a0' },
    } })],
  }[scenario] ?? [saved('a', { serverId: 'server-a', requestHeaders: { 'X-Gate': 'door' } })];
  writeFileSync(path.join(directory, 'settings.json'), JSON.stringify({
    desktopMiniChatGlobalShortcut: '', desktopQuakeModeEnabled: false, desktopDefaultHostId: 'a', desktopHosts: hosts,
  }));

  let hook = null;
  const matches = (pattern, url) => url.startsWith(pattern.replace(/\*$/, ''));
  const directFetch = globalThis.fetch;
  const passHook = async (url, headers, webContentsId) => {
    if (!hook || !hook.urls.some((pattern) => matches(pattern, url))) return headers;
    const answer = await new Promise((resolve) => hook.listener({ url, method: 'GET', requestHeaders: headers, webContentsId }, resolve));
    if (answer.cancel) throw new Error('net::ERR_BLOCKED_BY_CLIENT');
    return answer.requestHeaders ?? headers;
  };
  const chromiumFetch = async (url, { headers = {}, ...options } = {}, webContentsId) => (
    directFetch(url, { ...options, headers: await passHook(String(url), Object.fromEntries(new Headers(headers)), webContentsId) })
  );

  const ready = Promise.withResolvers();
  const navigated = Promise.withResolvers();
  const { electron, windows, handlers } = installNativeElectron({
    directory,
    app: { whenReady: () => ready.promise, getAppPath: () => fileURLToPath(new URL('.', import.meta.url)) },
    fetch: async (url, options) => (String(url).startsWith(address) ? directFetch(url, options) : Response.json({ status: 'ok' })),
    onNavigate(_window, url) {
      if (url.includes('/index.html')) navigated.resolve(url);
    },
  });
  electron.net.fetch = (url, options) => (String(url).startsWith(address) ? chromiumFetch(url, options) : Promise.resolve(Response.json({ status: 'ok' })));
  electron.session.defaultSession = Object.assign(Object.create(electron.session.defaultSession), {
    webRequest: { onBeforeRequest() {}, onHeadersReceived() {}, onBeforeSendHeaders(filter, listener) { hook = listener ? { urls: filter.urls, listener } : null; } },
  });
  electron.session.fromPartition('').fetch = (url, options) => chromiumFetch(url, options);
  electron.Notification = class extends EventEmitter {
    static isSupported() { return true; }
    constructor({ body }) {
      super();
      this.body = body;
    }
    show() { whenShown(this.body).resolve(); }
  };
  const { existsSync } = fs;
  const { spawn } = childProcess;
  const isNotifier = (file) => path.basename(String(file)) === 'openchamber-notifier';
  fs.existsSync = (file) => isNotifier(file) || existsSync(file);
  childProcess.spawn = (command, ...rest) => {
    if (!isNotifier(command)) return spawn(command, ...rest);
    const helper = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), unref() {}, kill() {} });
    helper.stdin.on('data', (line) => whenShown(JSON.parse(line).body).resolve());
    return helper;
  };
  syncBuiltinESMExports();
  electron.BrowserWindow.prototype.setAlwaysOnTop = () => {};
  await import('./main.mjs');
  ready.resolve();
  await navigated.promise;
  const [window] = windows;
  for (let step = 0; step < 100 && !window.__ocRuntimeConfig; step += 1) await delay(10);
  window.webContents.isLoading = () => false;
  const invoke = (command, args = {}) => handlers.get('openchamber:invoke')({ sender: window.webContents }, command, args);
  const page = async (owner, { url = '/api/session', headers, token = owner.__ocRuntimeConfig.clientToken } = {}) => {
    let all = headers;
    if (all == null) {
      all = { ...owner.__ocRuntimeConfig.requestHeaders };
      if (token) all.Authorization = `Bearer ${token}`;
    }
    return chromiumFetch(`${address}${url}`, { headers: all }, owner.webContents.id).then(({ status }) => status, () => 'blocked');
  };
  const socket = async (owner) => {
    const url = `${address.replace('http', 'ws')}/api/events?oc_url_token=minted`;
    const headers = await passHook(url, {}, owner.webContents.id).catch(() => null);
    if (!headers) return 'blocked';
    const request = http.request(`${address}/api/events?oc_url_token=minted`, { headers: { Connection: 'Upgrade', Upgrade: 'websocket' } });
    const closed = new Promise((resolve) => request.on('error', resolve).on('close', resolve));
    request.end();
    await closed;
    return 'sent';
  };
  const everyWay = async (owner) => [
    await page(owner), await page(owner, { url: '/api/notifications/stream?oc_url_token=minted', headers: {} }),
    await socket(owner), await page(owner, { url: '/auth/session', headers: { Cookie: 'sid=1' } }),
  ];
  const sent = [200, 200, 'sent', 200];
  const kept = ['blocked', 'blocked', 'blocked', 'blocked'];
  const stillSaved = async () => {
    const [host] = (await invoke('desktop_hosts_get')).hosts;
    assert.deepEqual([host.id, host.clientToken, host.serverId], ['a', 'token-a', 'server-a']);
  };
  const got = (token, machine) => arrived.some((line) => line.startsWith(`Bearer ${token} -> ${machine} `));

  if (scenario === 'start-right' || scenario === 'start-slow') {
    assert.equal(window.__ocRuntimeConfig.clientToken, 'token-a');
    assert.ok(got('token-a', 'server-a'));
    assert.deepEqual(await everyWay(window), sent);
  } else if (scenario === 'start-taken') {
    assert.deepEqual(arrived, []);
    assert.match(window.__ocInitScript, /"status":"unreachable"/);
    await stillSaved();
    await serve('server-a');
    await invoke('desktop_new_window_for_host', { hostId: 'a' });
    assert.deepEqual(await everyWay(windows.at(-1)), sent);
  } else if (scenario === 'open-taken' || scenario === 'open-renamed') {
    assert.deepEqual(await everyWay(window), sent);
    await serve(scenario === 'open-taken' ? 'server-b' : 'server-a2');
    arrived.length = 0;
    assert.deepEqual(await everyWay(window), kept);
    assert.deepEqual(await Promise.all([page(window), page(window), page(window)]), ['blocked', 'blocked', 'blocked']);
    assert.deepEqual(arrived, []);
    await stillSaved();
    await serve('server-a');
    assert.deepEqual(await everyWay(window), sent);
  } else if (scenario === 'open-restarting') {
    await serve(null);
    assert.equal(await page(window), 'blocked');
    await serve('server-a', { healthStatus: 503 });
    arrived.length = 0;
    assert.equal(await page(window), 'blocked');
    assert.ok(!got('token-a', 'server-a'));
    await serve('server-a', { healthDelayMs: 1_500 });
    assert.equal(await page(window), 200);
    assert.ok(got('token-a', 'server-a'));
    await stillSaved();
  } else if (scenario === 'switch-taken') {
    await serve('server-b');
    arrived.length = 0;
    await invoke('desktop_new_window_for_host', { hostId: 'a' });
    assert.equal(windows.at(-1).__ocRuntimeConfig.clientToken, 'token-a');
    assert.deepEqual(await everyWay(windows.at(-1)), kept);
    await invoke('desktop_open_session_mini_chat_window', { sessionId: 'ses_1', runtimeKey: 'host:a', apiBaseUrl: address });
    assert.equal(windows.at(-1).__ocMiniChat, true);
    assert.deepEqual(await everyWay(windows.at(-1)), kept);
    assert.equal((await invoke('desktop_host_update_server', { hostId: 'a' })).status, 'failed');
    assert.equal((await invoke('desktop_host_probe', { url: address, clientToken: 'token-a', requestHeaders: { 'X-Gate': 'door' } })).status, 'unreachable');
    assert.deepEqual(arrived, []);
  } else if (scenario === 'switch-right') {
    arrived.length = 0;
    await invoke('desktop_new_window_for_host', { hostId: 'a' });
    assert.deepEqual(await everyWay(windows.at(-1)), sent);
    await invoke('desktop_open_session_mini_chat_window', { sessionId: 'ses_1', runtimeKey: 'host:a', apiBaseUrl: address });
    assert.deepEqual(await everyWay(windows.at(-1)), sent);
    assert.equal((await invoke('desktop_host_update_server', { hostId: 'a' })).status, 'started');
    assert.equal((await invoke('desktop_host_probe', { url: address, clientToken: 'token-a' })).status, 'ok');
  } else if (scenario === 'password') {
    const login = { url: address, password: 'typed', requestHeaders: { 'X-Gate': 'door' } };
    arrived.length = 0;
    await invoke('desktop_remote_password_login', login);
    assert.deepEqual(arrived, ['gate door -> server-a /auth/session']);
    await serve('server-b');
    arrived.length = 0;
    assert.equal((await invoke('desktop_remote_password_login', login)).ok, true);
    assert.deepEqual(arrived, []);
    assert.equal(await page(window, { url: '/api/client-auth/pairing/redeem', headers: { 'X-Gate': 'door' } }), 200);
    assert.equal(await page(window, { url: '/api/client-auth/pairing/redeem' }), 'blocked');
    assert.equal(await page(window, { token: 'issued' }), 200);
  } else if (scenario === 'shared-address') {
    arrived.length = 0;
    assert.equal(await page(window, { token: 'token-b' }), 'blocked');
    assert.equal(await socket(window), 'blocked');
    assert.equal(await page(window, { token: 'token-a' }), 200);
    assert.equal(await socket(window), 'sent');
    await serve('server-b');
    assert.equal(await page(window, { token: 'token-a' }), 'blocked');
    assert.equal(await page(window, { token: 'token-b' }), 200);
    assert.equal(await page(window, { token: 'token-old' }), 200);
    assert.ok(!got('token-a', 'server-b') && !got('token-b', 'server-a'));
  } else if (scenario === 'gateway') {
    assert.equal(await page(window), 200);
    await serve('server-b', { gated: true });
    arrived.length = 0;
    assert.equal(await page(window), 'blocked');
    assert.deepEqual(arrived, ['gate door -> server-b /health']);
  } else if (scenario.startsWith('notifications')) {
    const streamed = (machine) => arrived.includes(`Bearer token-a -> ${machine} /api/notifications/stream`);
    const announce = async (body) => {
      await streamOpen.promise;
      for (const stream of events) stream.write(`data: ${JSON.stringify({ type: 'openchamber:notification', properties: { title: 'Done', body, tag: body } })}\n\n`);
      await whenShown(body).promise;
    };
    await invoke('desktop_set_window_runtime_key', { runtimeKey: 'host:a', privateRelay: false });
    await announce('before');
    assert.ok(streamed('server-a'));
    streamOpen = Promise.withResolvers();
    await serve('server-b');
    Object.assign(asked, { count: 0, enough: 2 });
    arrived.length = 0;
    await asked.reached.promise;
    assert.deepEqual(arrived, []);
    await serve('server-a', { healthDelayMs: 1_500 });
    await announce('after');
    assert.ok(streamed('server-a') && !streamed('server-b'));
    await stillSaved();
  } else {
    await serve('server-b');
    assert.equal(await page(window), 200);
    assert.ok(got('token-a', 'server-b'));
  }
  process.exit(0);
}
