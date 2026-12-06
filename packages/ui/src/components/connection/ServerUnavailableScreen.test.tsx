import React, { act } from 'react';
import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import type { Root } from 'react-dom/client';

const dom = new Window({ url: 'http://localhost' });
const originals = new Map<string, PropertyDescriptor | undefined>();
const unmounts: Root[] = [];

beforeAll(() => {
  for (const [name, value] of Object.entries({
    window: dom, document: dom.document, navigator: dom.navigator, localStorage: dom.localStorage,
    getComputedStyle: dom.getComputedStyle.bind(dom),
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom), cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    HTMLElement: dom.HTMLElement, Element: dom.Element, Node: dom.Node, Event: dom.Event, CustomEvent: dom.CustomEvent,
    IS_REACT_ACT_ENVIRONMENT: true,
    fetch: async () => new Response('{}', { status: 503, headers: { 'Content-Type': 'application/json' } }),
  })) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
});

afterEach(async () => {
  for (const root of unmounts.splice(0)) await act(async () => root.unmount());
  document.body.innerHTML = '';
  const { useServerAvailabilityStore } = await import('@/lib/serverAvailability');
  const { switchRuntimeEndpoint } = await import('@/lib/runtime-switch');
  useServerAvailabilityStore.setState({ unavailable: null, checking: false });
  const { resumeAutoConnect } = await import('@/apps/mobileAutoConnectGate');
  resumeAutoConnect();
  switchRuntimeEndpoint({ apiBaseUrl: '', clientToken: null, runtimeKey: '' });
});

afterAll(() => {
  for (const [name, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
});

const renderNotice = async (native: boolean, unavailable: 'server' | 'opencode') => {
  Object.assign(dom, { Capacitor: { isNativePlatform: () => native } });
  const { createRoot } = await import('react-dom/client');
  const { I18nProvider } = await import('@/lib/i18n');
  const { ServerUnavailableScreen } = await import('./ServerUnavailableScreen');
  const { useServerAvailabilityStore } = await import('@/lib/serverAvailability');
  const { switchRuntimeEndpoint } = await import('@/lib/runtime-switch');
  switchRuntimeEndpoint({ apiBaseUrl: 'http://192.0.2.10:2606', clientToken: null, runtimeKey: 'saved-server' });
  useServerAvailabilityStore.setState({ unavailable, checking: false });
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  unmounts.push(root);
  const apis = {} as Parameters<typeof ServerUnavailableScreen>[0]['apis'];
  await act(async () => root.render(<I18nProvider><ServerUnavailableScreen apis={apis} /></I18nProvider>));
  return [...container.querySelectorAll('button')].find((element) => element.textContent === 'Use another server') ?? null;
};

test('the phone app leaves a server that stopped answering for the server list', async () => {
  const { getRuntimeKey, MOBILE_DISCONNECTED_RUNTIME_KEY } = await import('@/lib/runtime-switch');
  const button = await renderNotice(true, 'server');
  expect(button).not.toBeNull();
  await act(async () => button?.click());
  for (let attempt = 0; attempt < 250 && getRuntimeKey() !== MOBILE_DISCONNECTED_RUNTIME_KEY; attempt += 1) {
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
  }
  expect(getRuntimeKey()).toBe(MOBILE_DISCONNECTED_RUNTIME_KEY);
  const { isAutoConnectSuppressed } = await import('@/apps/mobileAutoConnectGate');
  expect(isAutoConnectSuppressed()).toBe(true);
});

test('no server list button when only OpenCode is down or outside the phone app', async () => {
  expect(await renderNotice(true, 'opencode')).toBeNull();
  expect(await renderNotice(false, 'server')).toBeNull();
});
