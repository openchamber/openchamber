import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { installNativeElectron } from './test-support/native-electron.mjs';

const scenario = process.env.OPENCHAMBER_PAIRED_STARTUP_TEST;
const PAIRED = 'https://paired.example.test';
const HMR_UI = 'http://127.0.0.1:5173';
const LOCAL = 'http://127.0.0.1:3901';

if (!scenario) {
  for (const [name, mode] of [
    ['a bundled launch without Local sends no paired credentials to an unconfirmed address and still opens', 'bundled-unconfirmed'],
    ['a bundled launch opens a paired host directly once its identity is confirmed', 'bundled-confirmed'],
    ['a dev window falls back to Local behind the Vite proxy when the paired address is unconfirmed', 'hmr-unconfirmed'],
    ['a dev window keeps Local behind the Vite proxy at launch and after a trip to another host', 'hmr-local'],
  ]) {
    test(name, () => {
      const directory = mkdtempSync(path.join(os.tmpdir(), 'oc-paired-startup-'));
      try {
        const result = spawnSync(process.execPath, [
          '--conditions=openchamber-source',
          '--import', fileURLToPath(new URL('../web/scripts/register-server-sources.mjs', import.meta.url)),
          fileURLToPath(import.meta.url),
        ], {
          env: { ...process.env, OPENCHAMBER_PAIRED_STARTUP_TEST: mode, OPENCHAMBER_DATA_DIR: directory },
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
  // Each launch has its own module singletons, environment and settings directory.
  process.on('unhandledRejection', (error) => {
    console.error(error);
    process.exit(1);
  });
  const directory = process.env.OPENCHAMBER_DATA_DIR;
  const bundled = scenario.startsWith('bundled');
  process.resourcesPath = directory;
  process.env.OPENCHAMBER_SKIP_LOCAL_SERVER = bundled ? '1' : '0';
  process.env.OPENCHAMBER_SERVER_URL = '';
  process.env.OPENCHAMBER_ELECTRON_DEV = '1';
  process.env.OPENCHAMBER_ELECTRON_USE_BUNDLED_UI = bundled ? '1' : '0';
  process.env.OPENCHAMBER_HMR_API_PORT = '3901';
  process.env.OPENCHAMBER_HMR_UI_PORT = '5173';
  process.env.SHELL = '/bin/nu';
  delete process.env.OPENCHAMBER_ELECTRON_USE_PACKAGED_UI;
  writeFileSync(path.join(directory, 'settings.json'), JSON.stringify({
    desktopMiniChatGlobalShortcut: '',
    desktopQuakeModeEnabled: false,
    desktopLocalClientToken: 'local-token',
    desktopDefaultHostId: scenario === 'hmr-local' ? 'local' : 'paired',
    desktopHosts: [{
      id: 'paired', label: 'Paired', url: PAIRED, apiUrl: PAIRED,
      clientToken: 'paired-token', requestHeaders: { 'X-Paired': 'paired-secret' },
      relay: {
        relayUrl: 'wss://relay.example.test', serverId: 'server-a',
        hostEncPubJwk: { kty: 'EC', crv: 'P-256', x: 'x', y: 'y' },
      },
    }, {
      id: 'direct', label: 'Direct', url: 'https://direct.example.test', apiUrl: 'https://direct.example.test',
      clientToken: 'direct-token',
    }],
  }));

  const ready = Promise.withResolvers();
  const navigated = Promise.withResolvers();
  const requests = [];
  const { electron, windows, handlers } = installNativeElectron({
    directory,
    app: {
      whenReady: () => ready.promise,
      getAppPath: () => fileURLToPath(new URL('.', import.meta.url)),
    },
    fetch: async (url, options) => {
      requests.push({ url: String(url), headers: new Headers(options?.headers) });
      if (String(url).endsWith('/api/version')) {
        return Response.json({
          status: 'ok',
          openchamberVersion: '2.7.2',
          compatibility: { apiVersion: 1, minClientApiVersion: 1, capabilities: ['api.runtime-url.v1'] },
        });
      }
      return Response.json({ status: 'ok', ...(scenario === 'bundled-confirmed' && { serverId: 'server-a' }) });
    },
    onNavigate(_window, url) {
      if (url.includes('/index.html') || url.startsWith('http')) navigated.resolve(url);
    },
  });

  await import('./main.mjs');
  ready.resolve();
  const page = await navigated.promise;
  const [window] = windows;
  const readRuntime = () => {
    const event = { sender: window.webContents, senderFrame: { parent: null, origin: bundled ? 'openchamber-ui://app' : HMR_UI } };
    electron.ipcMain.emit('openchamber:read-runtime-config', event);
    return event.returnValue;
  };
  const reportRuntime = (runtimeKey) => handlers.get('openchamber:invoke')(
    { sender: window.webContents }, 'desktop_set_window_runtime_key', { runtimeKey, privateRelay: false },
  );
  const assertLocalBehindProxy = () => {
    const runtime = readRuntime();
    assert.equal(runtime.localOrigin, LOCAL);
    assert.equal(runtime.apiBaseUrl, '');
    assert.equal(runtime.clientToken, '');
    assert.equal(runtime.relayHostId, '');
    return runtime;
  };
  const pairedRequests = requests.filter(({ url }) => url.startsWith(PAIRED));

  if (bundled) assert.equal(page, 'openchamber-ui://app/index.html');
  else assert.equal(new URL(page).origin, HMR_UI);

  if (scenario === 'bundled-confirmed') {
    const version = pairedRequests.find(({ url }) => url === `${PAIRED}/api/version`);
    assert.equal(version.headers.get('authorization'), 'Bearer paired-token');
    assert.equal(readRuntime().apiBaseUrl, `${PAIRED}/`);
  } else if (scenario === 'hmr-local') {
    assertLocalBehindProxy();
    await reportRuntime('local');
    assert.equal(assertLocalBehindProxy().explicitRuntime, false, 'nobody has chosen a server yet');
    await reportRuntime('host:direct');
    assert.equal(readRuntime().apiBaseUrl, 'https://direct.example.test/');
    assert.equal(readRuntime().clientToken, 'direct-token');
    await reportRuntime('local');
    const back = assertLocalBehindProxy();
    assert.equal(back.runtimeKey, 'local');
    assert.equal(back.explicitRuntime, true);
  } else {
    assert.deepEqual(pairedRequests.map(({ url }) => url), [`${PAIRED}/health`]);
    assert.equal(pairedRequests[0].headers.get('authorization'), null);
    assert.equal(pairedRequests[0].headers.get('x-paired'), null);
    const runtime = readRuntime();
    assert.equal(runtime.apiBaseUrl, '');
    assert.equal(runtime.clientToken, '');
    assert.deepEqual(runtime.requestHeaders, {});
    // The page still restores the paired host itself, so the fallback must not read as a chosen Local.
    assert.equal(runtime.explicitRuntime, false);
    if (!bundled) assertLocalBehindProxy();
  }
  process.exit(0);
}
