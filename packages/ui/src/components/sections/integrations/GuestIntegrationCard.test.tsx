import { afterAll, beforeEach, expect, spyOn, test } from 'bun:test';
import React, { act } from 'react';
import { Window } from 'happy-dom';
import type { InstalledGuest } from '@/lib/guests/types';
import type { GuestOauthStatus } from '@/lib/guests/oauth';

const browser = new Window({ url: 'http://localhost/' });
Object.assign(globalThis, {
  window: browser, document: browser.document, navigator: browser.navigator, localStorage: browser.localStorage,
  Element: browser.Element, HTMLElement: browser.HTMLElement, Node: browser.Node, Event: browser.Event, CustomEvent: browser.CustomEvent,
  MutationObserver: browser.MutationObserver, ResizeObserver: browser.ResizeObserver,
  getComputedStyle: browser.getComputedStyle.bind(browser),
  requestAnimationFrame: browser.requestAnimationFrame.bind(browser), cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
  IS_REACT_ACT_ENVIRONMENT: true,
});

const requests: Array<{ path: string; body: string }> = [];
const status = (settings: Record<string, string>): GuestOauthStatus => ({
  connection: { connected: false, account: '' }, hasClient: true, settings, secretsSet: [], redirectUri: '',
});
const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
  const request = input instanceof Request ? input : new Request(new URL(String(input), 'http://localhost/'), init);
  if (request.method !== 'GET') requests.push({ path: new URL(request.url).pathname, body: await request.text() });
  return request.method === 'GET' ? new Response('{}', { status: 404 }) : Response.json(status({ site: 'stored' }));
});

const { createRoot } = await import('react-dom/client');
const { I18nProvider } = await import('@/lib/i18n');
const { GuestIntegrationCard } = await import('./GuestIntegrationsSection');
const { useGuestOauthStore } = await import('@/lib/guests/oauth-store');
const host = document.createElement('div');
document.body.append(host);
let root = createRoot(host);

const guest: InstalledGuest = {
  id: 'acme', name: 'Acme', icon: 'rocket', source: 'path', enabled: true, version: '1.0.0', capabilities: { requested: [], granted: [] },
  integration: { name: 'Acme', description: 'Issue tracker', auth: 'oauth', settings: [{ id: 'site', label: 'Site' }] },
};

beforeEach(async () => {
  await act(async () => root.unmount());
  requests.length = 0;
  useGuestOauthStore.setState({ byId: { acme: status({ site: 'stored' }) } });
  root = createRoot(host);
  await act(async () => root.render(<I18nProvider><GuestIntegrationCard guest={guest} /></I18nProvider>));
  await act(async () => host.querySelector('button')?.click());
});
afterAll(async () => {
  await act(async () => root.unmount());
  fetchSpy.mockRestore();
  await browser.happyDOM.close();
});

const field = (match: (input: HTMLInputElement) => boolean) => {
  const found = [...document.querySelectorAll('input')].find(match);
  if (!found) throw new Error(`Missing field in: ${document.body.innerHTML.slice(0, 3000)}`);
  return found;
};
const type = (input: HTMLInputElement, value: string) => act(async () => {
  Object.getOwnPropertyDescriptor(browser.HTMLInputElement.prototype, 'value')?.set?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
});

test('a status read while the card waits keeps a setting that is still being typed', async () => {
  await type(field((input) => input.value === 'stored'), 'half typ');
  await act(async () => useGuestOauthStore.getState().setStatus('acme', status({ site: 'stored' })));
  expect(field((input) => input.value === 'half typ')).toBeDefined();

  await act(async () => useGuestOauthStore.getState().setStatus('acme', status({ site: 'changed elsewhere' })));
  expect(field((input) => input.value === 'changed elsewhere')).toBeDefined();
});

test('Connect saves a corrected client even when one was saved before', async () => {
  await type(field((input) => input.type !== 'password' && input.value === ''), 'right-client');
  const connect = [...document.querySelectorAll('button')].find((button) => button.textContent?.trim() === 'Connect');
  await act(async () => connect?.click());
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  expect(requests.some((request) => request.body.includes('right-client'))).toBe(true);
});
