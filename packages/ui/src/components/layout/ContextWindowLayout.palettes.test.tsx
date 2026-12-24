import { plugin } from 'bun';
import { afterEach, beforeEach, expect, test } from 'bun:test';
import React, { act } from 'react';
import type { Root } from 'react-dom/client';
import { Window } from 'happy-dom';

plugin({ name: 'vite-worker-url', setup(build) {
  build.onLoad({ filter: /\?worker&url$/ }, () => ({ contents: 'export default "";', loader: 'js' }));
} });

const browser = new Window({ url: 'http://localhost' });
const pending = () => new Promise<Response>(() => undefined);

for (const [key, value] of Object.entries({
  window: browser,
  document: browser.document,
  navigator: browser.navigator,
  localStorage: browser.localStorage,
  Event: browser.Event,
  CustomEvent: browser.CustomEvent,
  Element: browser.Element,
  HTMLElement: browser.HTMLElement,
  HTMLInputElement: browser.HTMLInputElement,
  Node: browser.Node,
  Text: browser.Text,
  Document: browser.Document,
  DocumentFragment: browser.DocumentFragment,
  ShadowRoot: browser.ShadowRoot,
  customElements: browser.customElements,
  MutationObserver: browser.MutationObserver,
  SVGElement: browser.SVGElement,
  ResizeObserver: browser.ResizeObserver,
  KeyboardEvent: browser.KeyboardEvent,
  matchMedia: browser.matchMedia.bind(browser),
  getComputedStyle: browser.getComputedStyle.bind(browser),
  requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
  cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
  IS_REACT_ACT_ENVIRONMENT: true,
  fetch: pending,
})) {
  Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
}

const { createRoot } = await import('react-dom/client');
const { I18nProvider } = await import('@/lib/i18n');
const { TooltipProvider } = await import('@/components/ui/tooltip');
const { OpenCode } = await import('@opencode/client');
const { SyncProvider } = await import('@/sync/sync-context');
const { RuntimeAPIProvider } = await import('@/contexts/RuntimeAPIProvider');
const { ThemeSystemProvider } = await import('@/contexts/ThemeSystemContext');
const { createWebAPIs } = await import('../../../../web/src/api');
const { shortcutRegistry } = await import('@/lib/shortcuts');
const { useI18nStore } = await import('@/lib/i18n/store');
const { useUIStore } = await import('@/stores/useUIStore');
const { ContextWindowLayout } = await import('./ContextWindowLayout');

const apis = createWebAPIs();
const sdk = OpenCode.make({ baseUrl: 'http://palette.test', fetch: pending });
let root: Root;

const flush = async () => {
  for (let index = 0; index < 20; index += 1) {
    await act(async () => { await Promise.resolve(); });
  }
};

const waitFor = async (check: () => boolean) => {
  for (let index = 0; index < 100; index += 1) {
    await act(async () => { await Promise.resolve(); });
    if (check()) return true;
  }
  return check();
};

beforeEach(() => {
  useUIStore.setState({ isCommandPaletteOpen: false, isFileContentSearchOpen: false });
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.replaceChildren();
});

test('the context panel window mounts palettes and registers their shortcuts', async () => {
  await act(async () => root.render(
    <SyncProvider sdk={sdk} directory="/repo">
      <RuntimeAPIProvider apis={apis}>
        <ThemeSystemProvider>
          <I18nProvider><TooltipProvider><ContextWindowLayout /></TooltipProvider></I18nProvider>
        </ThemeSystemProvider>
      </RuntimeAPIProvider>
    </SyncProvider>,
  ));
  await flush();

  expect(shortcutRegistry.get('find_in_files')).toBeDefined();
  expect(document.querySelector('[data-slot="dialog-content"]')).toBeNull();

  await act(async () => useUIStore.getState().setCommandPaletteOpen(true));
  expect(await waitFor(() => Boolean(document.querySelector('[data-slot="dialog-content"]')))).toBe(true);
  expect(document.querySelector('[data-slot="dialog-content"] [data-slot="command-input"]')?.getAttribute('placeholder')).toBe(
    useI18nStore.getState().dictionary['commandPalette.input.placeholder'],
  );

  await act(async () => useUIStore.getState().setCommandPaletteOpen(false));
  expect(await waitFor(() => !document.querySelector('[data-slot="dialog-content"]'))).toBe(true);
  await act(async () => useUIStore.getState().setFileContentSearchOpen(true));
  expect(await waitFor(() => Boolean(document.querySelector('[data-slot="dialog-content"]')))).toBe(true);
  expect(document.querySelector('[data-slot="dialog-content"] [data-slot="command-input"]')?.getAttribute('placeholder')).toBe(
    useI18nStore.getState().dictionary['sidebarFilesTree.search.contentsPlaceholder'],
  );
});
