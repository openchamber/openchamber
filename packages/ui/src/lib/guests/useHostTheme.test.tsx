import { afterAll, afterEach, beforeEach, expect, test } from 'bun:test';
import React, { act } from 'react';
import type { Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import type { HostReadyContext } from '@openchamber/sdk';

import type { ThemeContextValue } from '@/contexts/theme-system-context';

const browser = new Window({ url: 'http://localhost/' });
const globals = {
  window: browser, document: browser.document, navigator: browser.navigator,
  Node: browser.Node, Element: browser.Element, HTMLElement: browser.HTMLElement, Event: browser.Event,
  getComputedStyle: browser.getComputedStyle.bind(browser), IS_REACT_ACT_ENVIRONMENT: true,
};
const previous = Object.keys(globals).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
for (const [name, value] of Object.entries(globals)) Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });

// After the DOM globals: React DOM decides at load whether it runs in a browser.
const { createRoot } = await import('react-dom/client');
const { ThemeSystemContext } = await import('@/contexts/theme-system-context');
const { getDefaultTheme } = await import('@/lib/theme/themes');
const { useUIStore } = await import('@/stores/useUIStore');
const { useHostTheme } = await import('./useHostTheme');

const originalFontSize = useUIStore.getState().fontSize;
const unavailable = (): never => { throw new Error('not used'); };
const contextFor = (corners: number | undefined): ThemeContextValue => ({
  currentTheme: { ...getDefaultTheme(true), corners },
  availableThemes: [], customThemeIds: [], customThemesLoading: false,
  themeMode: 'dark', lightThemeId: '', darkThemeId: '',
  setTheme: unavailable, reloadCustomThemes: unavailable, importTheme: unavailable, deleteImportedTheme: unavailable,
  setThemeMode: unavailable, setLightThemePreference: unavailable, setDarkThemePreference: unavailable,
});

let root: Root;
let sent: HostReadyContext['theme'][] = [];
const Probe = () => {
  sent.push(useHostTheme());
  return null;
};
const render = (corners?: number) => act(async () => {
  root.render(<ThemeSystemContext.Provider value={contextFor(corners)}><Probe /></ThemeSystemContext.Provider>);
});

beforeEach(() => {
  sent = [];
  document.documentElement.style.fontSize = '16px';
  document.documentElement.style.setProperty('--radius', 'calc(0.5625rem * 1)');
  root = createRoot(document.body.appendChild(document.createElement('div')));
});

afterEach(async () => {
  await act(async () => { root.unmount(); });
  useUIStore.setState({ fontSize: originalFontSize });
  document.body.replaceChildren();
  document.documentElement.removeAttribute('style');
});

afterAll(async () => {
  for (const [name, descriptor] of previous) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor); else Reflect.deleteProperty(globalThis, name);
  }
  await browser.happyDOM.close();
});

test('a frame gets the app radius in pixels, not in its own smaller rem', async () => {
  await render();
  expect(sent.at(-1)?.tokens).toMatchObject({ radius: '9px', fontSize: '14px' });
});

test('a theme switch sends its own corners from the first render', async () => {
  await render();
  for (const [corners, radius] of [[2, '18px'], [0.5, '4.5px'], [0, '0px']] as const) {
    sent = [];
    await render(corners);
    expect(new Set(sent.map((theme) => theme.tokens.radius))).toEqual(new Set([radius]));
  }
});

test('the radius follows the interface size together with the corners', async () => {
  await render(1.5);
  expect(sent.at(-1)?.tokens.radius).toBe('13.5px');
  await act(async () => {
    document.documentElement.style.fontSize = '20px';
    useUIStore.setState({ fontSize: originalFontSize + 25 });
  });
  expect(sent.at(-1)?.tokens).toMatchObject({ radius: '16.88px', fontSize: '17.5px' });
});
