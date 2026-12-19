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
  const context = { hosts: [{ id: 'switched', url: 'https://new.example/prefix', relay: {}, requestHeaders: { 'X-Host': 'new' } }] };
  expect(resolveClosingRuntime(window, context).relayHostId).toBe('switched');
  window.__ocPrivateRelay = false;
  expect(resolveClosingRuntime(window, context)).toMatchObject({
    apiBaseUrl: 'https://new.example/prefix',
    requestHeaders: { 'X-Host': 'new' },
    relayHostId: '',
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
      { id: 'paired', url: 'https://paired.example', relay: { serverId: 'srv' } },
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
  // A paired host has no address of its own here: the renderer picks the direct route or the relay.
  expect(switchTo('host:paired', true)).toMatchObject({ apiBaseUrl: '', relayHostId: 'paired', runtimeKey: 'host:paired' });
  expect(bootAddressForWindow(window, context, { apiBaseUrl: 'http://127.0.0.1:3000' })).toBeNull();
  expect(switchTo('local')).toBe(created);
  expect(bootAddressForWindow(window, context, { apiBaseUrl: '' })).toBe(created.apiBaseUrl);
  expect(switchTo('host:removed')).toBe(created);
});
