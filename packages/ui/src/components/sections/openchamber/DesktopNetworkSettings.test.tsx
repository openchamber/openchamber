import { afterAll, expect, mock, test } from 'bun:test';
import React, { act } from 'react';
import { Window } from 'happy-dom';
import type { DesktopSettings } from '@/lib/desktop';

const browser = new Window({ url: 'http://127.0.0.1:2606/' });
const invoke = async (command: string) => (command === 'desktop_get_lan_address' ? '192.168.1.20' : null);
Object.assign(globalThis, {
  window: Object.assign(browser, {
    __OPENCHAMBER_ELECTRON__: { runtime: 'electron' },
    __OPENCHAMBER_DESKTOP__: { invoke },
  }),
  document: browser.document, navigator: browser.navigator, localStorage: browser.localStorage,
  Element: browser.Element, HTMLElement: browser.HTMLElement, Node: browser.Node, Event: browser.Event, CustomEvent: browser.CustomEvent,
  MutationObserver: browser.MutationObserver, ResizeObserver: browser.ResizeObserver,
  getComputedStyle: browser.getComputedStyle.bind(browser),
  requestAnimationFrame: browser.requestAnimationFrame.bind(browser), cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
  IS_REACT_ACT_ENVIRONMENT: true,
});
let saved: DesktopSettings = {};
const persistence = await import('@/lib/persistence');
mock.module('@/lib/persistence', () => ({ ...persistence, loadDesktopSettings: async () => saved }));

const { createRoot } = await import('react-dom/client');
const { I18nProvider } = await import('@/lib/i18n');
const { switchRuntimeEndpoint } = await import('@/lib/runtime-switch');
switchRuntimeEndpoint({ apiBaseUrl: 'http://127.0.0.1:2606', clientToken: null, runtimeKey: 'local' });
const { DesktopNetworkSettings } = await import('./DesktopNetworkSettings');
const host = document.createElement('div');
document.body.append(host);
let root = createRoot(host);
const show = async (settings: DesktopSettings) => {
  await act(async () => root.unmount());
  saved = settings;
  root = createRoot(host);
  await act(async () => root.render(<I18nProvider><DesktopNetworkSettings /></I18nProvider>));
};

afterAll(async () => {
  await act(async () => root.unmount());
  await browser.happyDOM.close();
});

test('turning LAN access on for the first time names the address to open after the restart', async () => {
  await show({ desktopLanAccessEnabled: false, hasDesktopUiPassword: true });
  expect(host.textContent).not.toContain('192.168.1.20');
  await act(async () => host.querySelector<HTMLElement>('[role="checkbox"]')?.click());
  expect(host.textContent).toContain('After restart, open from another device: http://192.168.1.20:2606');
});

test('an address is offered as open now only while LAN access runs, and not at all without a password', async () => {
  await show({ desktopLanAccessEnabled: true, hasDesktopUiPassword: true, desktopLanAccessActive: true });
  expect(host.textContent).toContain('192.168.1.20');
  expect(host.textContent).not.toContain('After restart');
  await show({ desktopLanAccessEnabled: true, hasDesktopUiPassword: false, desktopLanAccessBlockedReason: 'missing-password' });
  expect(host.textContent).not.toContain('192.168.1.20');
});
