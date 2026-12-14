import { afterEach, beforeEach, expect, test } from 'bun:test';
import React, { act } from 'react';
import type { Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import type { DesktopHost } from '@/lib/desktopHosts';

const dom = new Window({ url: 'http://localhost/' });
Object.assign(globalThis, {
  window: dom, document: dom.document, CustomEvent: dom.CustomEvent, navigator: dom.navigator, localStorage: dom.localStorage,
  Node: dom.Node, Element: dom.Element, HTMLElement: dom.HTMLElement,
  Event: dom.Event, MouseEvent: dom.MouseEvent, MutationObserver: dom.MutationObserver,
  requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
  cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
  getComputedStyle: dom.getComputedStyle.bind(dom), IS_REACT_ACT_ENVIRONMENT: true,
});

const EDGE = 'https://edge.example/instance';

type InvokeArgs = {
  hostId?: string;
  enabled?: boolean;
  url?: string;
  input?: { hosts: DesktopHost[]; defaultHostId?: string | null; initialHostChoiceCompleted?: boolean };
};
type InvokeCall = { command: string; args?: InvokeArgs };
type LoginPayload = { hostId?: string; status?: string; serverId?: string; origin?: string };
type StatusAnswer = { directSession: boolean; hostId: string | null };
type LoginAnswer = { status: string };
type OptInAnswer = { ok: boolean; hostId: string; enabled: boolean };

let hosts: DesktopHost[];
let statusResult: StatusAnswer | null;
let loginResult: LoginAnswer;
let optInResult: OptInAnswer;
let invokeCalls: InvokeCall[];
let savedHostsInput: InvokeArgs['input'] | null;
let emitLogin: ((event: { payload?: LoginPayload }) => void) | null;

const invoke = async (command: string, args?: InvokeArgs) => {
  invokeCalls.push({ command, args });
  switch (command) {
    case 'desktop_direct_session_status': return statusResult;
    case 'desktop_direct_session_login': return loginResult;
    case 'desktop_direct_session_set_opt_in': return optInResult;
    case 'desktop_hosts_get': return { hosts, defaultHostId: hosts[0]?.id ?? null, initialHostChoiceCompleted: true };
    case 'desktop_hosts_set': {
      const input = args?.input;
      if (input) {
        savedHostsInput = input;
        hosts = input.hosts;
      }
      return null;
    }
    default: return null;
  }
};
const listen = async (event: string, handler: (event: { payload?: LoginPayload }) => void) => {
  if (event === 'openchamber:direct-session') emitLogin = handler;
  return () => {
    if (event === 'openchamber:direct-session') emitLogin = null;
  };
};

const { I18nProvider } = await import('@/lib/i18n');
const { DirectProxySignIn } = await import('./DirectProxySignIn');
const { createRoot } = await import('react-dom/client');

let root: Root;
let container: HTMLElement;

beforeEach(() => {
  hosts = [{ id: 'host-a', label: 'Edge', url: EDGE, apiUrl: EDGE, serverId: 'server-a', clientToken: 'oc_token' }];
  statusResult = { directSession: false, hostId: null };
  loginResult = { status: 'opened' };
  optInResult = { ok: true, hostId: 'host-a', enabled: true };
  invokeCalls = [];
  savedHostsInput = null;
  emitLogin = null;
  Object.assign(dom, {
    __OPENCHAMBER_ELECTRON__: { runtime: 'electron' },
    __OPENCHAMBER_DESKTOP__: { invoke, listen },
  });
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.replaceChildren();
});

const flush = async () => {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
};

const render = async (props: { hostId?: string; hostUrl?: string; onContinue?: () => void } = {}) => {
  await act(async () => root.render(
    <I18nProvider>
      <DirectProxySignIn hostId={props.hostId ?? 'host-a'} hostUrl={props.hostUrl ?? EDGE} onContinue={props.onContinue} />
    </I18nProvider>,
  ));
  await flush();
};

const button = (text: string) => [...container.querySelectorAll<HTMLButtonElement>('button')]
  .find((element) => element.textContent?.trim() === text);

const emit = async (payload: LoginPayload) => {
  await act(async () => emitLogin?.({ payload: { hostId: 'host-a', ...payload } }));
};

test('shows nothing when the saved connection is not a direct HTTPS host', async () => {
  hosts = [{ id: 'host-a', label: 'Relay', url: 'relay://server-a', relay: { serverId: 'server-a', relayUrl: 'wss://relay.example', hostEncPubJwk: { kty: 'EC', crv: 'P-256', x: 'x' } } }];
  await render();
  expect(container.textContent).toBe('');
});

test('shows nothing when the desktop bridge does not know the command', async () => {
  statusResult = null;
  await render();
  expect(container.textContent).toBe('');
});

test('signs in through the proxy and continues after verification', async () => {
  let continued = 0;
  await render({ onContinue: () => { continued += 1; } });

  await act(async () => button('Sign in through proxy')!.click());
  expect(invokeCalls.find((call) => call.command === 'desktop_direct_session_set_opt_in')?.args).toEqual({ hostId: 'host-a', enabled: true });
  expect(invokeCalls.find((call) => call.command === 'desktop_direct_session_login')?.args).toEqual({ hostId: 'host-a' });
  expect(container.textContent).toContain('Sign in in the window that opened');

  await emit({ status: 'verified', serverId: 'server-a' });
  expect(container.textContent).toContain('Signed in through the proxy');

  await act(async () => button('Continue')!.click());
  expect(continued).toBe(1);
});

test('a first sign-in shows the discovered identity and saves nothing before confirmation', async () => {
  hosts = [{ id: 'host-a', label: 'Edge', url: EDGE, apiUrl: EDGE, clientToken: 'oc_token' }];
  await render();

  await act(async () => button('Sign in through proxy')!.click());
  expect(invokeCalls.some((call) => call.command === 'desktop_direct_session_set_opt_in')).toBe(false);
  expect(invokeCalls.some((call) => call.command === 'desktop_direct_session_login')).toBe(true);

  await emit({ status: 'discovered', serverId: 'server-a', origin: 'https://edge.example' });
  expect(container.textContent).toContain(EDGE);
  expect(container.textContent).toContain('server-a');
  expect(savedHostsInput).toBeNull();
  expect(invokeCalls.some((call) => call.command === 'desktop_direct_session_set_opt_in')).toBe(false);
  expect(document.activeElement?.textContent).toContain('Use this server');

  await act(async () => button('Use this server')!.click());
  await flush();
  expect(savedHostsInput?.hosts[0].serverId).toBe('server-a');
  expect(invokeCalls.filter((call) => call.command === 'desktop_direct_session_set_opt_in').at(-1)?.args).toEqual({ hostId: 'host-a', enabled: true });
  expect(invokeCalls.filter((call) => call.command === 'desktop_direct_session_login')).toHaveLength(2);

  await emit({ status: 'verified', serverId: 'server-a' });
  expect(container.textContent).toContain('Signed in through the proxy');
});

test('a changed server identity stops without saving or continuing', async () => {
  statusResult = { directSession: true, hostId: 'host-a' };
  await render();
  expect(container.textContent).toContain('Your proxy session expired');

  await act(async () => button('Sign in again')!.click());
  await emit({ status: 'identity-mismatch' });

  expect(container.textContent).toContain('The server identity changed');
  expect(button('Continue')).toBeUndefined();
  expect(savedHostsInput).toBeNull();
  expect(invokeCalls.some((call) => call.command === 'desktop_hosts_set')).toBe(false);
  expect(button('Turn off proxy sign-in')).toBeDefined();

  await act(async () => button('Turn off proxy sign-in')!.click());
  await flush();
  expect(invokeCalls.filter((call) => call.command === 'desktop_direct_session_set_opt_in').at(-1)?.args).toEqual({ hostId: 'host-a', enabled: false });
  expect(container.textContent).toContain('Proxy sign-in is off');
});

test('verification without a saved OpenChamber credential points at the OpenChamber sign-in', async () => {
  hosts = [{ id: 'host-a', label: 'Edge', url: EDGE, apiUrl: EDGE, serverId: 'server-a' }];
  await render({ onContinue: () => {} });
  await act(async () => button('Sign in through proxy')!.click());
  await emit({ status: 'verified', serverId: 'server-a' });
  expect(container.textContent).toContain('OpenChamber will ask you to sign in');
  expect(button('Continue')).toBeDefined();
});

test('a sign-in that cannot start says the server is unreachable', async () => {
  loginResult = { status: 'unavailable' };
  await render();
  await act(async () => button('Sign in through proxy')!.click());
  expect(container.textContent).toContain('The server did not answer');
  expect(button('Sign in through proxy')).toBeDefined();
});

test('ignores a login result for another saved connection', async () => {
  await render();
  await act(async () => button('Sign in through proxy')!.click());
  await act(async () => emitLogin?.({ payload: { hostId: 'host-b', status: 'identity-mismatch' } }));
  expect(container.textContent).not.toContain('The server identity changed');
  expect(container.textContent).toContain('Sign in in the window that opened');
});
