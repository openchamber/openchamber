import { plugin } from 'bun';
import { afterAll, expect, test } from 'bun:test';
import React, { act } from 'react';
import { Window } from 'happy-dom';
import { OpenCode } from '@opencode/client';

plugin({ name: 'vite-worker-url', setup(build) {
  build.onLoad({ filter: /\?worker&url$/ }, () => ({ contents: 'export default "";', loader: 'js' }));
} });

const browser = new Window({ url: 'http://localhost' });
// happy-dom has no compatMode, and KaTeX takes that for quirks mode.
Object.defineProperty(browser.document, 'compatMode', { value: 'CSS1Compat' });
const pending = () => new Promise<Response>(() => undefined);

for (const [key, value] of Object.entries({
  window: browser,
  document: browser.document,
  navigator: browser.navigator,
  localStorage: browser.localStorage,
  Node: browser.Node,
  Element: browser.Element,
  HTMLElement: browser.HTMLElement,
  customElements: browser.customElements,
  Event: browser.Event,
  MouseEvent: browser.MouseEvent,
  DOMRect: browser.DOMRect,
  CustomEvent: browser.CustomEvent,
  MutationObserver: browser.MutationObserver,
  ResizeObserver: browser.ResizeObserver,
  requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
  cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
  getComputedStyle: browser.getComputedStyle.bind(browser),
  fetch: pending,
  IS_REACT_ACT_ENVIRONMENT: true,
})) {
  Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
}
Object.assign(browser, {
  __OPENCHAMBER_DESKTOP__: { invoke: async () => null },
  __OPENCHAMBER_ELECTRON__: { runtime: 'electron' },
  __OPENCHAMBER_LOCAL_ORIGIN__: 'http://localhost',
  __OPENCHAMBER_API_BASE_URL__: 'http://localhost',
});

const { createRoot } = await import('react-dom/client');
const { I18nProvider } = await import('@/lib/i18n');
const { SyncProvider } = await import('@/sync/sync-context');
const { TooltipProvider } = await import('@/components/ui/tooltip');
const { RuntimeAPIProvider } = await import('@/contexts/RuntimeAPIProvider');
const { ThemeSystemProvider } = await import('@/contexts/ThemeSystemContext');
const { createWebAPIs } = await import('../../../../browser/src/api');
const { useUIStore } = await import('@/stores/useUIStore');
const { useDirectoryStore } = await import('@/stores/useDirectoryStore');
const { ContextPanel } = await import('../ContextPanel');

const DIRECTORY = '/repo';

afterAll(async () => {
  await browser.happyDOM.close();
});

test('the menu of a file tab opens with Reveal in Finder in place and asks the server nothing', async () => {
  const web = createWebAPIs();
  let requests = 0;
  const apis = { ...web, files: { ...web.files, getFileManager: async () => { requests += 1; return 'finder' as const; } } };
  const sdk = OpenCode.make({ baseUrl: 'http://panel.test', fetch: pending });
  useUIStore.setState({ contextPanelByDirectory: {}, contextSurfaceZones: {} });
  useDirectoryStore.setState({ currentDirectory: DIRECTORY });
  useUIStore.getState().openContextFile(DIRECTORY, `${DIRECTORY}/a.ts`);
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () => root.render(
      <SyncProvider sdk={sdk} directory={DIRECTORY}>
        <RuntimeAPIProvider apis={apis}>
          <ThemeSystemProvider>
            <I18nProvider><TooltipProvider><ContextPanel zone="right" /></TooltipProvider></I18nProvider>
          </ThemeSystemProvider>
        </RuntimeAPIProvider>
      </SyncProvider>,
    ));
    const answered = requests;
    expect(answered).toBeGreaterThan(0);

    const tab = host.querySelector('[role="tab"]');
    if (!tab) throw new Error('no file tab');
    // Synchronous act: the first render of the menu, before any answer could arrive.
    act(() => { tab.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })); });
    const items = [...document.querySelectorAll('[role="menuitem"]')].map((item) => item.textContent?.trim());
    expect(items.slice(0, 4)).toEqual(['Copy Path', 'Copy Relative Path', 'Reveal in Finder', 'Close']);
    expect(requests).toBe(answered);
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});
