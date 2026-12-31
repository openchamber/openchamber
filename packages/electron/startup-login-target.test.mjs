import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { installNativeElectron } from './test-support/native-electron.mjs';

const scenario = process.env.OPENCHAMBER_LOGIN_TARGET_TEST;

if (!scenario) {
  for (const [name, mode] of [
    ['a preview sends the token only to the machine of its own window', 'preview'],
    ['a new window takes the machine that holds the token, not the first one saved at the address', 'window'],
    ['a mini chat keeps the machine of the window that opened it', 'mini-chat'],
    ['a confirmed connect link reaches the page as the window showed it', 'connect'],
  ]) {
    test(name, () => {
      const directory = mkdtempSync(path.join(os.tmpdir(), 'oc-login-target-'));
      try {
        const result = spawnSync(process.execPath, [
          '--conditions=openchamber-source',
          '--import', fileURLToPath(new URL('../host-shared/register-sources.mjs', import.meta.url)),
          fileURLToPath(import.meta.url),
        ], {
          env: { ...process.env, OPENCHAMBER_LOGIN_TARGET_TEST: mode, OPENCHAMBER_DATA_DIR: directory },
          encoding: 'utf8',
          timeout: 15_000,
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

  const seen = [];
  const note = (request) => seen.push([request.url.split('?')[0], request.headers.authorization ?? null]);
  const answering = http.createServer((request, response) => {
    note(request);
    response.end(JSON.stringify({ serverId: 'server-b' }));
  });
  answering.on('upgrade', (request, socket) => {
    note(request);
    socket.destroy();
  });
  answering.listen(0, '127.0.0.1');
  await once(answering, 'listening');
  const address = `http://127.0.0.1:${answering.address().port}`;
  const saved = (id, extra) => ({ id, label: id, url: address, apiUrl: address, clientToken: `token-${id}`, ...extra });
  writeFileSync(path.join(directory, 'settings.json'), JSON.stringify({
    desktopMiniChatGlobalShortcut: '', desktopQuakeModeEnabled: false, desktopDefaultHostId: 'local',
    desktopHosts: [saved('a', { serverId: 'server-a' }), saved('b', { serverId: 'server-b' }), saved('old')],
  }));

  const ready = Promise.withResolvers();
  const navigated = Promise.withResolvers();
  const directFetch = globalThis.fetch;
  const { app, electron, windows, handlers } = installNativeElectron({
    directory,
    app: { whenReady: () => ready.promise, getAppPath: () => fileURLToPath(new URL('.', import.meta.url)) },
    fetch: async (url, options) => (String(url).startsWith(address) ? directFetch(url, options) : Response.json({ status: 'ok' })),
    onNavigate(_window, url) {
      if (url.includes('/index.html')) navigated.resolve(url);
    },
  });
  electron.BrowserWindow.prototype.setAlwaysOnTop = () => {};
  await import('./main.mjs');
  ready.resolve();
  await navigated.promise;
  const [window] = windows;
  window.webContents.isLoading = () => false;
  const invoke = (command, args) => handlers.get('openchamber:invoke')({ sender: window.webContents }, command, args);
  seen.length = 0;

  if (scenario === 'preview') {
    const visit = async (targetKey, clientToken) => {
      seen.length = 0;
      const { localPort } = await invoke('desktop_dev_tunnel_open', { baseUrl: address, port: 5173, targetKey, clientToken });
      const page = net.connect(localPort, '127.0.0.1');
      page.on('error', () => undefined);
      page.resume();
      page.write('GET / HTTP/1.1\r\nHost: preview\r\n\r\n');
      await once(page, 'close');
      return seen.map(([url, token]) => [url, token]);
    };
    const asked = ['/health', null];
    assert.deepEqual(await visit('host:a', 'token-a'), [asked]);
    assert.deepEqual(await visit('host:b', 'token-b'), [asked, ['/api/dev-tunnel', 'Bearer token-b']]);
    assert.deepEqual(await visit('', 'token-a'), [asked]);
    assert.deepEqual(await visit('host:old', 'token-old'), [['/api/dev-tunnel', 'Bearer token-old']]);
  } else if (scenario === 'window') {
    await invoke('desktop_new_window_at_url', { url: address, clientToken: 'token-b' });
    assert.equal(windows.at(-1).__ocRuntimeConfig.runtimeKey, 'host:b');
    assert.equal(windows.at(-1).__ocRuntimeConfig.clientToken, 'token-b');
    await invoke('desktop_new_window_at_url', { url: address, clientToken: 'token-of-nobody' });
    assert.equal(windows.at(-1).__ocRuntimeConfig.runtimeKey, '');
  } else if (scenario === 'mini-chat') {
    await invoke('desktop_open_session_mini_chat_window', { sessionId: 'ses_1', apiBaseUrl: address, clientToken: 'token-b', runtimeKey: 'host:b' });
    const chat = windows.at(-1);
    assert.equal(chat.__ocMiniChat, true);
    assert.equal(chat.__ocRuntimeConfig.runtimeKey, 'host:b');
    assert.equal(chat.__ocRuntimeConfig.clientToken, 'token-b');
  } else {
    const shown = Promise.withResolvers();
    electron.dialog.showMessageBox = async (...args) => {
      shown.resolve(args.at(-1));
      return { response: 0 };
    };
    const payload = {
      v: 2, pairingId: 'pair_1', secret: 'one-time', label: 'Studio\nTrusted',
      candidates: [{ type: 'lan', url: 'http://10.0.0.5:3000', priority: 50 }, { type: 'lan', url: 'http://127.0.0.1:3000', priority: 1 }],
    };
    const queued = Promise.withResolvers();
    window.webContents.send = (_channel, event) => { if (JSON.stringify(event ?? '').includes('host-actions-ready')) queued.resolve(); };
    app.emit('open-url', { preventDefault() {} }, `openchamber://connect?v=2&p=${Buffer.from(JSON.stringify(payload)).toString('base64url')}&extra=1`);
    const { detail, message } = await shown.promise;
    assert.ok(detail.indexOf('1. http://10.0.0.5:3000') !== -1 && detail.indexOf('1. http://10.0.0.5:3000') < detail.indexOf('2. http://127.0.0.1:3000'), detail);
    assert.ok(!message.includes('\n'), message);
    await queued.promise;
    const [action] = await invoke('desktop_take_pending_host_actions', {});
    const link = new URL(action.link);
    assert.equal(link.searchParams.get('extra'), null);
    const sent = JSON.parse(Buffer.from(link.searchParams.get('p'), 'base64url').toString('utf8'));
    assert.deepEqual(sent.candidates.map(({ url }) => url), ['http://10.0.0.5:3000', 'http://127.0.0.1:3000']);
  }
  process.exit(0);
}
