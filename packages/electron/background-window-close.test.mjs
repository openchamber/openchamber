import { expect, test } from 'bun:test';
import { bootAddressForWindow, bootRuntimeForWindow, createBackgroundWindowClose, resolveClosingRuntime, targetForWindowReopen, updateWindowRuntime } from './background-window-close.mjs';
import { createBackgroundWindowNotifications } from './background-window-notifications.mjs';

test('closing flushes the renderer once and keeps the app alive before destroying the window', async () => {
  const calls = [];
  const close = createBackgroundWindowClose({
    flushTimeoutMs: 500,
    persistGeometry: () => calls.push('geometry'),
  });
  let finishFlush;
  let finishDestroy;
  const destroyed = new Promise((resolve) => { finishDestroy = resolve; });
  const window = {
    isDestroyed: () => false,
    destroy() {
      expect(close.keepsApp()).toBe(true);
      calls.push('destroy');
      finishDestroy();
    },
    webContents: {
      executeJavaScript: () => new Promise((resolve) => { finishFlush = resolve; }),
      session: { flushStorageData: () => calls.push('storage') },
    },
  };
  const event = { preventDefault: () => calls.push('prevent') };
  close.close(event, window);
  close.close(event, window);
  expect(calls).toEqual(['prevent', 'geometry', 'prevent']);
  finishFlush();
  await destroyed;
  expect(calls.slice(-2)).toEqual(['storage', 'destroy']);
  close.openedMainWindow();
  expect(close.keepsApp()).toBe(false);
});

test('close uses the live host instead of the window creation endpoint', () => {
  const window = { __ocRuntimeKey: 'host:switched', __ocRuntimeConfig: { apiBaseUrl: 'https://old.example' } };
  const context = {
    hosts: [
      { id: 'switched', url: 'https://new.example/prefix', relay: {}, requestHeaders: { 'X-Host': 'new' } },
      { id: 'relay-only', url: 'relay://server-1', relay: { serverId: 'server-1' }, clientToken: 'relay-token' },
    ],
  };
  expect(resolveClosingRuntime(window, context).relayHostId).toBe('switched');
  window.__ocPrivateRelay = false;
  expect(resolveClosingRuntime(window, context)).toMatchObject({
    apiBaseUrl: 'https://new.example/prefix',
    requestHeaders: { 'X-Host': 'new' },
    relayHostId: '',
    explicitRuntime: true,
  });
  window.__ocRuntimeKey = 'host:relay-only';
  expect(resolveClosingRuntime(window, context)).toMatchObject({
    apiBaseUrl: '',
    relayHostId: 'relay-only',
    explicitRuntime: true,
  });
});

test('reopening refreshes the stored direct host credentials', () => {
  const runtime = { runtimeKey: 'host:switched', apiBaseUrl: 'https://old.example:8443', clientToken: 'fixture-revoked' };
  const context = { hosts: [{ id: 'switched', url: 'https://new.example', clientToken: 'fixture-current' }] };
  expect(targetForWindowReopen({ url: 'https://old.example:8443/index.html?section=chat', runtime }, context)).toEqual({
    url: 'https://new.example/index.html?section=chat',
    runtime: {
      runtimeKey: 'host:switched',
      apiBaseUrl: 'https://new.example',
      clientToken: 'fixture-current',
      requestHeaders: {},
    },
  });
});

test('the direct notification stream is reused and becomes ready only after registration', async () => {
  const started = Promise.withResolvers();
  const delivered = Promise.withResolvers();
  const encoder = new TextEncoder();
  let controller;
  let calls = 0;
  let signal;
  const notifications = createBackgroundWindowNotifications({ isLocal: () => false, notify: delivered.resolve });
  const input = {
    runtime: { apiBaseUrl: 'https://new.example/prefix' },
    runtimeKey: 'host:switched',
    storage: {
      fetch(url, options) {
        signal = options.signal;
        calls++;
        expect(url).toBe('https://new.example/prefix/api/notifications/stream');
        const body = new ReadableStream({
          start(stream) {
            controller = stream;
            signal.addEventListener('abort', () => stream.close(), { once: true });
          },
        });
        started.resolve();
        return Promise.resolve(new Response(body, { headers: { 'content-type': 'text/event-stream' } }));
      },
    },
  };
  try {
    const ready = notifications.start(input);
    await started.promise;
    expect(notifications.start(input)).toBe(ready);
    expect(calls).toBe(1);
    controller.enqueue(encoder.encode('data: {"type":"openchamber:notification-stream-ready"}\n\n'));
    await ready;
    controller.enqueue(encoder.encode('data: {"type":"openchamber:notification","properties":{"title":"Question","sessionId":"ses_fixture"}}\n\n'));
    expect(await delivered.promise).toMatchObject({ title: 'Question', sessionId: 'ses_fixture', runtimeKey: 'host:switched' });
    const owner = {};
    expect(notifications.start({ ...input, owner })).toBe(ready);
    notifications.start({ owner, runtime: null });
    expect(signal.aborted).toBe(true);
  } finally {
    notifications.stop();
  }
});

test('a reload boots a window on the server it was switched to', () => {
  const context = {
    hosts: [
      { id: 'a', url: 'https://remote.example', clientToken: 'token-a', requestHeaders: { 'X-Team': 'a' } },
      { id: 'paired', url: 'https://paired.example', clientToken: 'token-paired', requestHeaders: { 'X-Paired': '1' }, relay: { serverId: 'srv' } },
      { id: 'relay-only', url: 'relay://server-1', clientToken: 'token-relay', requestHeaders: { 'X-Relay': '1' }, relay: { serverId: 'server-1' } },
    ],
    localUrl: 'http://127.0.0.1:3000',
    localClientToken: 'token-local',
  };
  const created = { apiBaseUrl: 'http://127.0.0.1:3000/', clientToken: 'token-local', requestHeaders: {} };
  const window = { __ocRuntimeConfig: created, isDestroyed: () => false, once() {}, webContents: { session: {} } };
  const switchTo = (runtimeKey, privateRelay = false) => {
    updateWindowRuntime(window, { runtimeKey, privateRelay }, () => context, { start() {}, release() {} });
    return bootRuntimeForWindow(window, context);
  };

  expect(bootRuntimeForWindow(window, context)).toBe(created);
  expect(switchTo('local')).toBe(created);
  expect(switchTo('host:a')).toEqual({
    apiBaseUrl: 'https://remote.example', clientToken: 'token-a', requestHeaders: { 'X-Team': 'a' },
    relayHostId: '', explicitRuntime: true, runtimeKey: 'host:a',
  });
  // A paired host always restores through relayHostId on reload so desktopRelayRestore probes direct first and falls back to relay if offline.
  expect(switchTo('host:paired', false)).toEqual({
    apiBaseUrl: '', clientToken: '', requestHeaders: {},
    relayHostId: 'paired', explicitRuntime: true, runtimeKey: 'host:paired',
  });
  expect(bootAddressForWindow(window, context, { apiBaseUrl: 'http://127.0.0.1:3000' })).toBeNull();
  // A paired host on private relay restores through relay without exposing remote credentials against any fallback URL.
  expect(switchTo('host:paired', true)).toEqual({
    apiBaseUrl: '', clientToken: '', requestHeaders: {},
    relayHostId: 'paired', explicitRuntime: true, runtimeKey: 'host:paired',
  });
  expect(bootAddressForWindow(window, context, { apiBaseUrl: 'http://127.0.0.1:3000' })).toBeNull();
  // A relay-only host stored with relay://<serverId> is never treated as a direct URL even if privateRelay was false.
  expect(switchTo('host:relay-only', false)).toEqual({
    apiBaseUrl: '', clientToken: '', requestHeaders: {},
    relayHostId: 'relay-only', explicitRuntime: true, runtimeKey: 'host:relay-only',
  });
  // Explicitly switching back to Local preserves explicitRuntime so reload stays on Local even when a paired host is default.
  expect(switchTo('local')).toEqual({ ...created, explicitRuntime: true, runtimeKey: 'local' });
  expect(bootAddressForWindow(window, context, { apiBaseUrl: '' })).toBe(created.apiBaseUrl);
  expect(switchTo('host:removed')).toBe(created);
});

test('a reload after signing in again starts with the token saved for the window\'s own machine', () => {
  const url = 'https://same.example';
  const created = { apiBaseUrl: url, clientToken: 'refused', requestHeaders: {}, runtimeKey: 'host:a' };
  const window = { __ocRuntimeConfig: created, __ocEffectiveRuntime: created, __ocRuntimeKey: 'host:a' };
  const context = { hosts: [{ id: 'b', url, clientToken: 'token-b' }, { id: 'a', url, clientToken: 'signed-in' }] };
  expect(bootRuntimeForWindow(window, context)).toEqual({ ...created, clientToken: 'signed-in' });
  context.hosts[1].url = 'https://moved.example';
  delete context.hosts[1].clientToken;
  expect(bootRuntimeForWindow(window, context)).toMatchObject({ apiBaseUrl: 'https://moved.example', clientToken: '' });
});

test('switching between two saved entries at the same direct URL keeps the new entry credentials on reload', () => {
  const context = {
    hosts: [
      { id: 'manual', url: 'https://same.example', clientToken: 'manual-token', requestHeaders: { 'X-Entry': 'manual' } },
      { id: 'entry-2', url: 'https://same.example', clientToken: 'entry-2-token', requestHeaders: { 'X-Entry': 'two' } },
    ],
    localUrl: 'http://127.0.0.1:3000',
    localClientToken: 'token-local',
  };
  const created = {
    apiBaseUrl: 'https://same.example',
    clientToken: 'manual-token',
    requestHeaders: { 'X-Entry': 'manual' },
    runtimeKey: 'host:manual',
  };
  const window = { __ocRuntimeConfig: created, isDestroyed: () => false, once() {}, webContents: { session: {} } };
  const switchTo = (runtimeKey, privateRelay = false) => {
    updateWindowRuntime(window, { runtimeKey, privateRelay }, () => context, { start() {}, release() {} });
    return bootRuntimeForWindow(window, context);
  };

  expect(switchTo('host:manual')).toBe(created);
  expect(switchTo('host:entry-2')).toEqual({
    apiBaseUrl: 'https://same.example',
    clientToken: 'entry-2-token',
    requestHeaders: { 'X-Entry': 'two' },
    relayHostId: '',
    explicitRuntime: true,
    runtimeKey: 'host:entry-2',
  });
  expect(switchTo('host:manual')).toEqual({ ...created, explicitRuntime: true, runtimeKey: 'host:manual' });
});
