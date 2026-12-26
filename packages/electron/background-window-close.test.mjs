import { expect, test } from 'bun:test';
import { bootRuntimeForWindow, createBackgroundWindowClose, resolveClosingRuntime, targetForWindowReopen } from './background-window-close.mjs';
import { createBackgroundWindowNotifications } from './background-window-notifications.mjs';
import { readPackagedWindowRuntimeConfig } from './packaged-runtime-config.mjs';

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

test('a reload after signing in again starts with the token saved for the window\'s own machine', () => {
  const url = 'http://127.0.0.1:41000';
  const created = { apiBaseUrl: url, clientToken: 'refused', runtimeKey: 'host:a', requestHeaders: { 'x-key': 'a' } };
  const hosts = [
    { id: 'b', url, clientToken: 'token-b' },
    { id: 'a', url: `${url}/`, clientToken: 'renewed' },
  ];
  const boot = (config, savedHosts = hosts, reported = {}) => {
    const window = { __ocRuntimeConfig: config, ...reported };
    const runtime = bootRuntimeForWindow(window, { hosts: savedHosts, localUrl: 'http://127.0.0.1:3000', localClientToken: 'local' });
    return readPackagedWindowRuntimeConfig({ parent: null, origin: 'openchamber-ui://app' }, window, { clientToken: 'main' }, () => false, runtime);
  };

  expect(boot(created)).toMatchObject({ ...created, clientToken: 'renewed' });
  expect(boot(created, hosts, { __ocRuntimeKey: 'host:b' })).toMatchObject({ apiBaseUrl: url, clientToken: 'renewed', runtimeKey: 'host:a' });

  const kept = [
    ['the machine was removed', created, [hosts[0]]],
    ['the machine moved to another address', created, [{ ...hosts[1], url: 'https://elsewhere.example' }]],
    ['nothing is saved for the machine', created, [{ id: 'a', url }]],
    ['the window has no saved machine', { ...created, runtimeKey: 'host:__env' }, hosts],
    ['the window is on the relay', { ...created, relayHostId: 'a' }, hosts],
  ];
  for (const [reason, config, savedHosts] of kept) {
    expect(boot(config, savedHosts).clientToken, reason).toBe('refused');
  }
  expect(boot(undefined).clientToken).toBe('main');
});
