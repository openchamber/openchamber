import React, { act } from 'react';
import { afterAll, expect, spyOn, test } from 'bun:test';
import { Window } from 'happy-dom';

// A native phone whose key chain refuses every secret write. A connection must
// never be saved as holding a token it could not store, or the next launch
// finds the record, cannot read the token, and gives up on the server.
// This file runs in its own process, like the rest of the UI test suite.
const dom = new Window({ url: 'http://localhost' });
const secrets = new Map<string, string>();
const originals = new Map<string, PropertyDescriptor | undefined>();
for (const [name, value] of Object.entries({
  window: dom, document: dom.document, navigator: dom.navigator, localStorage: dom.localStorage,
  HTMLElement: dom.HTMLElement, Node: dom.Node, Event: dom.Event, CustomEvent: dom.CustomEvent,
  IS_REACT_ACT_ENVIRONMENT: true,
  Capacitor: {
    PluginHeaders: [{ name: 'SecureStorage', methods: ['internalGetItem', 'internalSetItem', 'internalRemoveItem'].map((name) => ({ name, rtype: 'promise' })) }],
    nativePromise: async (_plugin: string, method: string, options: { prefixedKey: string }) => {
      if (method === 'internalGetItem') return { data: secrets.get(options.prefixedKey) ?? null };
      if (method === 'internalSetItem') throw new Error('Keychain unavailable');
      secrets.delete(options.prefixedKey);
      return { success: true };
    },
  },
})) {
  originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
}
Object.assign(dom, { Capacitor: { isNativePlatform: () => true } });

const { createRoot } = await import('react-dom/client');
const { I18nProvider } = await import('@/lib/i18n');
const { switchRuntimeEndpoint, getRuntimeApiBaseUrl } = await import('@/lib/runtime-switch');
const { loadMobileConnections, upsertMobileConnection, useMobileConnection } = await import('./mobileConnections');

afterAll(async () => {
  await dom.happyDOM.close();
  for (const [name, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
});

const TOKEN_ERROR = 'Could not save the access token on this device. Try again.';
const url = 'https://token.example';

const mountHarness = async (authenticated: () => boolean) => {
  window.localStorage.clear();
  const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const requestUrl = String(input instanceof Request ? input.url : input);
    if (requestUrl.endsWith('/health')) return Response.json({ status: 'ok' });
    if (requestUrl.endsWith('/auth/session')) {
      return Response.json(init?.method === 'POST' ? { clientToken: 'issued-token' } : { authenticated: authenticated() });
    }
    return Response.json({});
  });
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  let controller: ReturnType<typeof useMobileConnection> | undefined;
  const state = { connected: 0 };
  const Harness = () => {
    controller = useMobileConnection(() => { state.connected += 1; });
    return null;
  };
  await act(async () => root.render(<I18nProvider><Harness /></I18nProvider>));
  const connection = () => {
    if (!controller) throw new Error('Connection controller not mounted');
    return controller;
  };
  const unmount = async () => {
    await act(async () => root.unmount());
    switchRuntimeEndpoint({ apiBaseUrl: '', clientToken: null });
    fetchSpy.mockRestore();
  };
  return { connection, state, unmount };
};

test('a token the phone cannot store is not saved as present and the connection reports the failure', async () => {
  await expect(upsertMobileConnection({ label: 'Token', candidates: [{ kind: 'direct', url }], clientToken: 'client-token' }))
    .rejects.toThrow('Mobile token storage unavailable');
  expect(await loadMobileConnections()).toEqual([]);
});

test('entering a token that cannot be stored shows the error and does not connect', async () => {
  const harness = await mountHarness(() => true);
  try {
    await act(async () => harness.connection().connect({ url, clientToken: 'client-token' }));
    expect(harness.connection().error).toBe(TOKEN_ERROR);
    expect(harness.state.connected).toBe(0);
    expect(getRuntimeApiBaseUrl()).toBe('');
    expect((await loadMobileConnections()).some((saved) => saved.hasToken)).toBe(false);
  } finally {
    await harness.unmount();
  }
});

test('a password sign-in whose token cannot be stored shows the error and does not connect', async () => {
  const harness = await mountHarness(() => false);
  try {
    await act(async () => harness.connection().connect({ url }));
    expect(harness.connection().pendingConnection).not.toBeNull();
    await act(async () => harness.connection().submitPassword('password'));
    expect(harness.connection().error).toBe(TOKEN_ERROR);
    expect(harness.state.connected).toBe(0);
    expect(getRuntimeApiBaseUrl()).toBe('');
    expect((await loadMobileConnections()).some((saved) => saved.hasToken)).toBe(false);
  } finally {
    await harness.unmount();
  }
});

test('saving a connection with a token that cannot be stored keeps the form open with the error', async () => {
  const harness = await mountHarness(() => true);
  try {
    let saved: Awaited<ReturnType<ReturnType<typeof harness.connection>['saveConnection']>> | undefined;
    await act(async () => { saved = await harness.connection().saveConnection({ url, clientToken: 'client-token' }); });
    expect(saved).toBeNull();
    expect(harness.connection().error).toBe(TOKEN_ERROR);
    expect(await loadMobileConnections()).toEqual([]);
  } finally {
    await harness.unmount();
  }
});
