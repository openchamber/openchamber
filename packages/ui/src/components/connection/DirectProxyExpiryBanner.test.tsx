import { afterEach, beforeEach, expect, test } from 'bun:test';
import React, { act } from 'react';
import type { Root } from 'react-dom/client';
import { Window } from 'happy-dom';

const dom = new Window({ url: 'http://localhost/' });
Object.assign(globalThis, {
  window: dom, document: dom.document, CustomEvent: dom.CustomEvent, navigator: dom.navigator, localStorage: dom.localStorage,
  Node: dom.Node, Element: dom.Element, HTMLElement: dom.HTMLElement,
  Event: dom.Event, MouseEvent: dom.MouseEvent, MutationObserver: dom.MutationObserver,
  requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
  cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
  getComputedStyle: dom.getComputedStyle.bind(dom), IS_REACT_ACT_ENVIRONMENT: true,
});

type LoginPayload = { hostId?: string; status?: string };
type InvokeArgs = { hostId?: string; enabled?: boolean };
type InvokeCall = { command: string; args?: InvokeArgs };

let loginListener: ((event: { payload?: LoginPayload }) => void) | null = null;
let invokeCalls: InvokeCall[] = [];
const optInAnswer = { ok: true, hostId: 'host-a', enabled: false };

const invoke = async (command: string, args?: InvokeArgs) => {
  invokeCalls.push({ command, args });
  if (command === 'desktop_direct_session_login') return { status: 'opened' };
  if (command === 'desktop_direct_session_set_opt_in') return optInAnswer;
  return null;
};
const listen = async (event: string, handler: (event: { payload?: LoginPayload }) => void) => {
  if (event === 'openchamber:direct-session') loginListener = handler;
  return () => {
    if (event === 'openchamber:direct-session' && loginListener === handler) loginListener = null;
  };
};

const { I18nProvider } = await import('@/lib/i18n');
const { DirectProxyExpiryBanner } = await import('./DirectProxyExpiryBanner');
const { useDirectProxyExpiryStore } = await import('@/lib/direct-proxy-expiry');
const { setDirectProxySignIn } = await import('@/lib/direct-proxy-sign-in');
const { createRoot } = await import('react-dom/client');

let root: Root;
let container: HTMLElement;

beforeEach(() => {
  loginListener = null;
  invokeCalls = [];
  useDirectProxyExpiryStore.getState().clear();
  Object.assign(dom, { __OPENCHAMBER_DESKTOP__: { invoke, listen } });
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.replaceChildren();
  useDirectProxyExpiryStore.getState().clear();
});

const flush = async () => {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
};

const render = async () => {
  await act(async () => root.render(<I18nProvider><DirectProxyExpiryBanner /></I18nProvider>));
  await flush();
};

const report = async (hostId: string) => {
  await act(async () => useDirectProxyExpiryStore.getState().report(hostId));
  await flush();
};

const emitLogin = async (payload: LoginPayload) => {
  await act(async () => loginListener?.({ payload: { hostId: 'host-a', ...payload } }));
  await flush();
};

const switchRuntime = async () => {
  await act(async () => {
    dom.dispatchEvent(new dom.CustomEvent('openchamber:runtime-endpoint-changed', {
      detail: {
        apiBaseUrl: 'https://other.example/instance',
        previousApiBaseUrl: 'https://edge.example/instance',
        runtimeKey: 'host:host-b',
        previousRuntimeKey: 'host:host-a',
      },
    }));
  });
  await flush();
};

const button = (text: string) => [...container.querySelectorAll<HTMLButtonElement>('button')]
  .find((element) => element.textContent?.trim() === text);
const dismissButton = () => container.querySelector<HTMLButtonElement>('button[aria-label="Dismiss"]');

test('shows nothing until a proxy refusal is recorded', async () => {
  await render();
  expect(container.textContent).toBe('');
});

test('the sign-in action targets the saved host that was refused', async () => {
  await render();
  await report('host-a');

  expect(container.textContent).toContain('Your proxy session expired');
  await act(async () => button('Sign in again')!.click());

  expect(invokeCalls.find((call) => call.command === 'desktop_direct_session_login')?.args).toEqual({ hostId: 'host-a' });
});

test('a verified sign-in clears the prompt', async () => {
  await render();
  await report('host-a');
  await emitLogin({ status: 'verified' });
  expect(container.textContent).toBe('');
});

test('dismissal hides the prompt and keeps a later refusal quiet for the same host', async () => {
  await render();
  await report('host-a');
  await act(async () => dismissButton()!.click());
  expect(container.textContent).toBe('');

  await report('host-a');
  expect(container.textContent).toBe('');

  await act(async () => useDirectProxyExpiryStore.getState().clear());
  await report('host-a');
  expect(container.textContent).toContain('Your proxy session expired');
});

test('switching to another host retires the prompt', async () => {
  await render();
  await report('host-a');
  await switchRuntime();
  expect(container.textContent).toBe('');
});

test('turning the opt-in off retires the prompt', async () => {
  await render();
  await report('host-a');
  await act(async () => { await setDirectProxySignIn('host-a', false); });
  expect(container.textContent).toBe('');
});
