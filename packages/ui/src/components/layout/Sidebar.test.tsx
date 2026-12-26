import { afterEach, beforeEach, expect, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Window } from 'happy-dom';

let browser: Window;
let root: Root;
let supportsSkipping = true;
const descriptors = new Map<string, PropertyDescriptor | undefined>();

beforeEach(() => {
  browser = new Window({ url: 'http://localhost', width: 1200, height: 800 });
  supportsSkipping = true;
  for (const [key, value] of Object.entries({
    window: browser,
    document: browser.document,
    navigator: browser.navigator,
    localStorage: browser.localStorage,
    Node: browser.Node,
    Element: browser.Element,
    HTMLElement: browser.HTMLElement,
    Event: browser.Event,
    CustomEvent: browser.CustomEvent,
    MutationObserver: browser.MutationObserver,
    ResizeObserver: browser.ResizeObserver,
    getComputedStyle: browser.getComputedStyle.bind(browser),
    requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
    cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
    matchMedia: () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }),
    CSS: { supports: () => supportsSkipping },
    IS_REACT_ACT_ENVIRONMENT: true,
  })) {
    descriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  }
  Object.defineProperty(browser, 'matchMedia', { value: globalThis.matchMedia, configurable: true });
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  await browser.happyDOM.close();
  for (const [key, descriptor] of descriptors) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
  descriptors.clear();
});

const show = async (isOpen: boolean) => {
  const [{ Sidebar }, { I18nProvider }] = await Promise.all([import('./Sidebar'), import('@/lib/i18n')]);
  await act(async () => root.render(
    <I18nProvider>
      <Sidebar isOpen={isOpen} isMobile={false}><button type="button">Session</button></Sidebar>
    </I18nProvider>,
  ));
};

const find = (selector: string): HTMLElement => {
  const element = document.querySelector<HTMLElement>(selector);
  if (!element) throw new Error(selector);
  return element;
};

test('the resize handle stays in the page and only hides while the sidebar is closed', async () => {
  await show(true);
  const handle = find('[role="separator"]');
  expect(handle.hidden).toBe(false);
  await show(false);
  expect(find('[role="separator"]')).toBe(handle);
  expect(handle.hidden).toBe(true);
  await show(true);
  expect(find('[role="separator"]')).toBe(handle);
  expect(handle.hidden).toBe(false);
});

test('a closed sidebar that skips rendering does not become inert', async () => {
  await show(true);
  await show(false);
  const card = find('aside');
  expect(card.style.contentVisibility).toBe('hidden');
  expect(card.hasAttribute('inert')).toBe(false);
  expect(card.className).not.toContain('pointer-events-none');
});

test('a closed sidebar is inert where the browser cannot skip rendering', async () => {
  supportsSkipping = false;
  await show(true);
  expect(find('aside').hasAttribute('inert')).toBe(false);
  await show(false);
  expect(find('aside').hasAttribute('inert')).toBe(true);
  expect(find('aside').className).toContain('pointer-events-none');
});
