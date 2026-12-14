import assert from 'node:assert/strict';
import { test } from 'bun:test';

import { createProxyBrowserWindowOpener } from './proxy-browser-window.mjs';

const fakeWindowClass = ({ failLoad = false } = {}) => {
  const windows = [];
  const options = [];
  class FakeBrowserWindow {
    constructor(config) {
      options.push(config);
      windows.push(this);
      this.destroyed = false;
      this.loaded = [];
      this.stopped = false;
      this.webContents = {
        session: {
          setDevicePermissionHandler() {},
          setPermissionCheckHandler() {},
          setPermissionRequestHandler() {},
        },
        setWindowOpenHandler() {},
        on() {},
        stop: () => { this.stopped = true; },
      };
    }
    once() {}
    show() {}
    destroy() { this.destroyed = true; }
    isDestroyed() { return this.destroyed; }
    async loadURL(url) {
      this.loaded.push(url);
      if (failLoad) throw new Error('load failed');
    }
  }
  return { FakeBrowserWindow, options, windows };
};

test('the opener creates a sandboxed window for the saved host and closes it when the first load fails', async () => {
  const { FakeBrowserWindow, options, windows } = fakeWindowClass({ failLoad: true });
  const open = createProxyBrowserWindowOpener({ BrowserWindow: FakeBrowserWindow, isBlocked: () => false, isLocalSender: () => true });

  await assert.rejects(open({ id: 'box', label: 'Box', proxyBrowser: true, url: 'https://box.example.test/app' }, {}), /load failed/);

  assert.equal(options.length, 1);
  assert.equal(options[0]?.title, 'Box');
  assert.equal(options[0]?.webPreferences.sandbox, true);
  assert.equal(options[0]?.webPreferences.contextIsolation, true);
  assert.equal(options[0]?.webPreferences.nodeIntegration, false);
  assert.equal(options[0]?.webPreferences.preload, undefined);
  assert.match(options[0]?.webPreferences.partition, /^persist:openchamber-proxy-/);
  assert.equal(windows[0]?.__ocProxyHostId, 'box');
  assert.deepEqual(windows[0]?.loaded, ['https://box.example.test/app']);
  assert.equal(windows[0]?.destroyed, true);
});

test('the opener refuses remote senders and ineligible saved hosts before creating a window', async () => {
  const { FakeBrowserWindow, options } = fakeWindowClass();
  const remoteOpen = createProxyBrowserWindowOpener({ BrowserWindow: FakeBrowserWindow, isBlocked: () => false, isLocalSender: () => false });
  await assert.rejects(remoteOpen({ id: 'box', proxyBrowser: true, url: 'https://box.example.test' }, {}), /local app/);

  const open = createProxyBrowserWindowOpener({ BrowserWindow: FakeBrowserWindow, isBlocked: () => false, isLocalSender: () => true });
  await assert.rejects(open({ id: 'box', proxyBrowser: true, url: 'http://box.example.test' }, {}), /HTTPS/);
  await assert.rejects(open({ id: 'box', proxyBrowser: true, url: 'https://box.example.test', relay: {} }, {}), /opted-in direct host/);
  assert.equal(options.length, 0);
});
