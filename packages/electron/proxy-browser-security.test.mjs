import assert from 'node:assert/strict';
import { test } from 'bun:test';

import { hardenProxyBrowserWindow, isProxyBrowserEligible, proxyBrowserPartition } from './proxy-browser-security.mjs';

test('proxy browser denies permission grants and untracked child windows', () => {
  const handlers = {};
  const listeners = {};
  const window = {
    webContents: {
      session: {
        setPermissionRequestHandler: (handler) => { handlers.request = handler; },
        setPermissionCheckHandler: (handler) => { handlers.check = handler; },
        setDevicePermissionHandler: (handler) => { handlers.device = handler; },
      },
      setWindowOpenHandler: (handler) => { handlers.popup = handler; },
      on: (event, handler) => { listeners[event] = handler; },
    },
  };
  hardenProxyBrowserWindow(window);
  let granted;
  handlers.request({}, 'camera', (allowed) => { granted = allowed; });
  assert.equal(granted, false);
  assert.equal(handlers.check({}, 'geolocation', 'https://login.example.test'), false);
  assert.equal(handlers.device(), false);
  assert.deepEqual(handlers.popup({ url: 'https://login.example.test' }), { action: 'deny' });
  for (const event of ['will-navigate', 'will-redirect']) {
    let prevented = false;
    listeners[event]({ preventDefault: () => { prevented = true; } }, 'https://portal.example.test/login');
    assert.equal(prevented, false);
    listeners[event]({ preventDefault: () => { prevented = true; } }, 'http://portal.example.test/login');
    assert.equal(prevented, true);
  }
});

test('proxy browser opt-in applies only to direct saved HTTPS hosts and partitions change with origin', () => {
  assert.equal(isProxyBrowserEligible({ proxyBrowser: true, url: 'https://one.example.test' }), true);
  assert.equal(isProxyBrowserEligible({ proxyBrowser: true, url: 'https://one.example.test', relay: {} }), false);
  assert.equal(isProxyBrowserEligible({ proxyBrowser: true, url: 'https://one.example.test', sshForwarded: true }), false);
  assert.equal(isProxyBrowserEligible({ proxyBrowser: true, url: 'http://one.example.test' }), false);
  assert.equal(isProxyBrowserEligible({ proxyBrowser: true, url: 'https://user:pass@one.example.test' }), false);
  assert.equal(isProxyBrowserEligible({ url: 'https://one.example.test' }), false);
  assert.notEqual(proxyBrowserPartition('host', 'https://one.example.test'), proxyBrowserPartition('host', 'https://two.example.test'));
});

