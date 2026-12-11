import React, { act } from 'react';
import { afterAll, afterEach, beforeAll, expect, spyOn, test } from 'bun:test';
import { Window } from 'happy-dom';
import { createRoot, type Root } from 'react-dom/client';
import { ThemeSystemProvider } from '@/contexts/ThemeSystemContext';
import { I18nProvider } from '@/lib/i18n';
import { useServerAvailabilityStore } from '@/lib/serverAvailability';
import { useConfigStore } from '@/stores/useConfigStore';
import { ServerUnavailableScreen } from './ServerUnavailableScreen';
import { isChatActionUnavailable } from './connectionRecovery';
import { startConnectionRecoveryWatch } from './watchConnectionRecovery';
import { ConnectionNoticeHost } from './ConnectionNoticeHost';

test('cold recovery keeps its full screen; an open reader keeps its editor and focus', async () => {
  const win = new Window({ url: 'http://localhost' });
  const globals = { window: win, document: win.document, localStorage: win.localStorage, IS_REACT_ACT_ENVIRONMENT: true };
  const before = new Map(Object.keys(globals).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { configurable: true, value });
  const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ isOpenCodeReady: true }));
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const noticeParents: unknown[] = [];
  const recordNotice = (records: ReturnType<InstanceType<typeof win.MutationObserver>['takeRecords']>) => {
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (node instanceof win.HTMLElement && (node.hasAttribute('data-connection-notice') || node.querySelector('[data-connection-notice]'))) {
          noticeParents.push(record.target);
        }
      }
    }
  };
  const observer = new win.MutationObserver(recordNotice);
  useConfigStore.setState({ isConnected: false, connectionPhase: 'connecting' });
  const stop = startConnectionRecoveryWatch();
  const render = (warmOnly: boolean) => act(async () => root.render(
      <ThemeSystemProvider><I18nProvider>
        <textarea defaultValue="Unsent reply" />
        <div data-composer><ConnectionNoticeHost /></div>
        <ServerUnavailableScreen apis={{ settings: {} }} warmOnly={warmOnly} />
      </I18nProvider></ThemeSystemProvider>,
  ));
  try {
    await render(false);
    await act(async () => useServerAvailabilityStore.setState({ unavailable: 'server' }));
    const coldDialog = container.querySelector('[role="alertdialog"][aria-modal="true"]');
    expect(coldDialog?.querySelector('h1')?.textContent).toBe("OpenChamber isn't answering");
    expect([...coldDialog?.querySelectorAll('button') ?? []].map((button) => button.textContent)).toEqual(['Check again', 'Copy logs']);
    await act(async () => useServerAvailabilityStore.setState({ unavailable: 'opencode' }));
    expect([...coldDialog?.querySelectorAll('button') ?? []].map((button) => button.textContent)).toEqual(['Restart OpenCode', 'Check again', 'Copy logs']);
    await render(true);
    expect(container.querySelectorAll('[role="alertdialog"]')).toHaveLength(0);
    expect(isChatActionUnavailable()).toBe(false);
    await act(async () => useConfigStore.setState({ isConnected: true, connectionPhase: 'connected' }));
    const editor = container.querySelector('textarea');
    const status = container.querySelector('[role="status"]');
    const host = container.querySelector('[data-composer] > div');
    expect(host).not.toBeNull();
    observer.observe(win.document.body, { childList: true, subtree: true });
    expect(status?.textContent).toBe('');
    editor?.focus();
    await act(async () => {
      useConfigStore.setState({ isConnected: false, connectionPhase: 'reconnecting' });
      useServerAvailabilityStore.setState({ unavailable: 'server' });
    });
    expect(container.querySelectorAll('[aria-modal="true"]')).toHaveLength(0);
    expect(container.querySelectorAll('[role="status"]')).toHaveLength(1);
    expect(container.querySelector('[data-composer] [data-connection-notice]')?.textContent).toContain("OpenChamber isn't answering");
    recordNotice(observer.takeRecords());
    expect(noticeParents).toEqual([host]);
    expect(status?.textContent).toContain("OpenChamber isn't answering");
    expect(container.textContent).toContain("OpenChamber isn't answering");
    expect(document.activeElement).toBe(editor);
    expect(editor?.value).toBe('Unsent reply');
    expect(isChatActionUnavailable()).toBe(true);
    const disclosure = host?.querySelector('details');
    if (!disclosure) throw new Error('Connection disclosure did not mount');
    disclosure.open = true;
    await act(async () => useServerAvailabilityStore.setState({ unavailable: 'opencode' }));
    expect(host?.querySelector('details')).toBe(disclosure);
    expect(disclosure.open).toBe(true);
    expect(container.textContent).toContain("OpenCode isn't answering");
    expect(container.textContent).toContain('Restart OpenCode');
    expect(container.textContent).toContain('Copy logs');
    const retry = [...container.querySelectorAll('button')].find((button) => button.textContent === 'Check again');
    expect(retry).toBeDefined();
    await act(async () => { retry?.click(); });
    expect(fetchSpy.mock.calls.some(([request]) => String(request).endsWith('/health'))).toBe(true);
    expect(container.querySelectorAll('[data-connection-notice]')).toHaveLength(0);
    expect(status?.textContent).toBe('');
    expect(editor?.value).toBe('Unsent reply');
    await act(async () => useConfigStore.setState({ isConnected: true }));
    expect(isChatActionUnavailable()).toBe(false);
  } finally {
    observer.disconnect();
    await act(async () => root.unmount());
    stop();
    fetchSpy.mockRestore();
    useConfigStore.setState({ isConnected: false, connectionPhase: 'connecting' });
    useServerAvailabilityStore.setState({ unavailable: null });
    for (const [key, descriptor] of before) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
    await win.happyDOM.close();
  }
});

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
