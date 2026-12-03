import assert from 'node:assert/strict';
import test from 'node:test';

import { createLocalRuntimePreflight } from './local-runtime-preflight.mjs';

const setup = ({ busy = [] } = {}) => {
  const webRequest = { listener: null, filter: null, onBeforeRequest(filter, listener) {
    if (filter === null) {
      this.filter = null;
      this.listener = null;
      return;
    }
    this.filter = filter;
    this.listener = listener;
  } };
  let issued = 0;
  const preflight = createLocalRuntimePreflight({
    getWebRequest: () => webRequest,
    issueToken: () => `oc_client_desktop_${++issued}`,
    isPortFree: async (port) => !busy.includes(port),
    pickUnusedPort: async () => 61000,
    defaultPort: 57123,
  });
  const request = () => new Promise((resolve) => webRequest.listener({ url: 'http://127.0.0.1:4000/health' }, resolve));
  return { preflight, webRequest, request };
};

test('the window learns the address the server will take before the server starts', async () => {
  const { preflight } = setup({ busy: [4000] });
  assert.equal(await preflight.predictOrigin(4000, '127.0.0.1', (port) => `http://127.0.0.1:${port}`), 'http://127.0.0.1:57123');
  assert.equal(await preflight.choosePort(4000, '127.0.0.1'), 57123);
});

test('a warm start predicts the port the running server already holds, so the window loads once', async () => {
  const { preflight } = setup({ busy: [4000] });
  assert.equal(await preflight.predictOrigin(4000, '127.0.0.1', (port) => `http://127.0.0.1:${port}`, { storedPortServedByUs: true }), 'http://127.0.0.1:4000');
});

test('requests wait for the server and go through once it answers on the predicted address, whatever else the window reloads for', async () => {
  const { preflight, webRequest, request } = setup();
  await preflight.predictOrigin(4000, '127.0.0.1', (port) => `http://127.0.0.1:${port}`);
  assert.deepEqual(webRequest.filter.urls, ['http://127.0.0.1:4000/*', 'ws://127.0.0.1:4000/*']);
  const pending = request();
  preflight.releaseRequests('http://127.0.0.1:4000');
  assert.deepEqual(await pending, {});
  await Promise.resolve();
  assert.equal(webRequest.listener, null);
});

test('requests to a predicted address the server did not take, or with no server of ours, are cancelled until the window has reloaded, so the token never reaches a stranger', async () => {
  const { preflight, webRequest, request } = setup();
  await preflight.predictOrigin(4000, '127.0.0.1', (port) => `http://127.0.0.1:${port}`);
  const pending = request();
  preflight.releaseRequests('http://127.0.0.1:57123');
  assert.deepEqual(await pending, { cancel: true });
  await Promise.resolve();
  assert.deepEqual(await request(), { cancel: true });
  preflight.endHold();
  await Promise.resolve();
  assert.equal(webRequest.listener, null);
});

test('a prediction that lands after startup settled holds nothing', async () => {
  const { preflight, webRequest } = setup();
  preflight.releaseRequests('http://127.0.0.1:4000');
  await preflight.predictOrigin(4000, '127.0.0.1', (port) => `http://127.0.0.1:${port}`);
  assert.equal(webRequest.listener, null);
});

test('the window gets the process token only once the server is ours; until then the stored one stays', () => {
  const { preflight } = setup();
  assert.equal(preflight.tokenFor('stored'), 'stored');
  const own = preflight.ownToken();
  preflight.markServerOwned();
  assert.equal(preflight.tokenFor('stored'), own);
  assert.equal(preflight.ownToken(), own);
});

test('the server import waits for the main window to report its first content, and only that window counts', async () => {
  const listeners = new Map();
  const mainSender = {};
  const preflight = createLocalRuntimePreflight({
    getWebRequest: () => ({ onBeforeRequest() {} }),
    issueToken: () => 'token',
    isPortFree: async () => true,
    pickUnusedPort: async () => 1,
    defaultPort: 2,
    ipcMain: { on: (channel, listener) => listeners.set(channel, listener) },
    isMainWindowSender: (sender) => sender === mainSender,
  });
  let started = false;
  const wait = preflight.afterStartupContent(new Promise(() => {}), { afterLoadMs: 10_000, capMs: 10_000 }).then(() => { started = true; });
  listeners.get('openchamber:startup-content-ready')({ sender: {} });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(started, false);
  listeners.get('openchamber:startup-content-ready')({ sender: mainSender });
  await wait;
  assert.equal(started, true);
  assert.equal(await preflight.afterStartupContent(null, { afterLoadMs: 1, capMs: 1 }), undefined);
});
