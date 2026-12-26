import { afterAll, beforeEach, expect, mock, test } from 'bun:test';
import React, { act } from 'react';
import { Window } from 'happy-dom';
import type { DesktopHost, HostProbeResult } from '@/lib/desktopHosts';

const browser = new Window({ url: 'http://localhost/' });
Object.assign(globalThis, {
  window: browser, document: browser.document, navigator: browser.navigator, localStorage: browser.localStorage,
  Element: browser.Element, HTMLElement: browser.HTMLElement, Node: browser.Node, Event: browser.Event, CustomEvent: browser.CustomEvent,
  MutationObserver: browser.MutationObserver, ResizeObserver: browser.ResizeObserver,
  getComputedStyle: browser.getComputedStyle.bind(browser),
  requestAnimationFrame: browser.requestAnimationFrame.bind(browser), cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
  IS_REACT_ACT_ENVIRONMENT: true,
});

const SERVER = 'https://box.example';
const paired: DesktopHost = { id: 'box', label: 'Studio box', url: SERVER, apiUrl: SERVER, clientToken: 'paired-token', requestHeaders: { 'X-Gate': 'open' } };
let saved: DesktopHost[] = [];
let probe: HostProbeResult = { status: 'ok', latencyMs: 5 };
const desktopHosts = await import('@/lib/desktopHosts');
mock.module('@/lib/desktopHosts', () => ({
  ...desktopHosts,
  desktopHostsGet: async () => ({ hosts: [paired], defaultHostId: null }),
  desktopHostsSet: async (config: { hosts: DesktopHost[] }) => { saved = config.hosts; },
  desktopHostProbe: async () => probe,
}));

const { createRoot } = await import('react-dom/client');
const { I18nProvider } = await import('@/lib/i18n');
const { RemoteConnectionForm } = await import('./RemoteConnectionForm');
const host = document.createElement('div');
document.body.append(host);
let root = createRoot(host);
const show = async (props: Partial<React.ComponentProps<typeof RemoteConnectionForm>>) => {
  await act(async () => root.unmount());
  root = createRoot(host);
  await act(async () => root.render(<I18nProvider><RemoteConnectionForm onBack={() => {}} {...props} /></I18nProvider>));
};
// A label that keeps its width renders its other texts hidden beside the shown one.
const shownText = (element: Element) => {
  const copy = document.createElement('div');
  copy.innerHTML = element.innerHTML;
  copy.querySelectorAll('[aria-hidden="true"]').forEach((hidden) => hidden.remove());
  return copy.textContent?.trim();
};
const button = (label: string) => {
  const found = [...host.querySelectorAll('button')].find((element) => shownText(element) === label);
  if (!found) throw new Error(`Missing button: ${label}`);
  return found;
};

beforeEach(() => { saved = []; probe = { status: 'ok', latencyMs: 5 }; });
afterAll(async () => {
  await act(async () => root.unmount());
  await browser.happyDOM.close();
});

test('connecting to a saved server again keeps its name, token and headers', async () => {
  await show({ initialUrl: SERVER });
  await act(async () => button('Connect & Restart').click());
  expect(saved).toEqual([paired]);
});

test('Choose different server returns to the saved servers when this one does not answer', async () => {
  probe = { status: 'unreachable', latencyMs: 0 };
  let left = 0;
  await show({ showInstancePicker: true, initialUrl: SERVER, onBack: () => { left += 1; } });
  expect(host.textContent).toContain('Studio box');
  await act(async () => button('Add server').click());
  await act(async () => button('Test Connection').click());
  await act(async () => button('Choose Different Server').click());
  expect(host.textContent).toContain('Studio box');
  expect(left).toBe(0);
});
