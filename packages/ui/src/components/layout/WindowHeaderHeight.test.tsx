import { plugin } from 'bun';
import { afterEach, beforeEach, expect, test } from 'bun:test';
import React, { act } from 'react';
import type { Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import { OpenCode } from '@opencode/client';
import { I18nProvider } from '@/lib/i18n';
import { SyncProvider } from '@/sync/sync-context';
import { TooltipProvider } from '@/components/ui/tooltip';

plugin({ name: 'vite-worker-url', setup(build) {
  build.onLoad({ filter: /\?worker&url$/ }, () => ({ contents: 'export default "";', loader: 'js' }));
} });

const browser = new Window({ url: 'http://localhost' });
const headerObservers = new Set<() => void>();
const reported: unknown[] = [];
const pending = () => new Promise<Response>(() => undefined);
let headerHeight = 40;
let root: Root;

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
  CustomEvent: browser.CustomEvent,
  MutationObserver: browser.MutationObserver,
  ResizeObserver: class {
    constructor(private readonly notify: () => void) {}
    observe(target: HTMLElement) { if (target.tagName === 'HEADER') headerObservers.add(this.notify); }
    unobserve() {}
    disconnect() { headerObservers.delete(this.notify); }
  },
  requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
  cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
  getComputedStyle: browser.getComputedStyle.bind(browser),
  fetch: pending,
  IS_REACT_ACT_ENVIRONMENT: true,
})) {
  Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
}
Object.assign(browser, {
  __OPENCHAMBER_ELECTRON__: { runtime: 'electron' },
  __OPENCHAMBER_PLATFORM__: 'darwin',
  __OPENCHAMBER_MACOS_MAJOR__: 26,
  __OPENCHAMBER_DESKTOP__: {
    invoke: async (command: string, args: { height?: number }) => {
      if (command === 'desktop_set_traffic_light_header_height') reported.push(args.height);
      return null;
    },
  },
});
Object.defineProperty(browser.HTMLElement.prototype, 'getBoundingClientRect', {
  configurable: true,
  value: function (this: HTMLElement) {
    const height = this.tagName === 'HEADER' ? headerHeight : 0;
    return { height, width: 100, top: 0, left: 0, right: 100, bottom: height, x: 0, y: 0, toJSON: () => ({}) };
  },
});

const { createRoot } = await import('react-dom/client');
const { RuntimeAPIProvider } = await import('@/contexts/RuntimeAPIProvider');
const { ThemeSystemProvider } = await import('@/contexts/ThemeSystemContext');
const { createWebAPIs } = await import('../../../browser/src/api');
const { MiniChatLayout } = await import('@/components/mini-chat/MiniChatLayout');
const { ContextWindowLayout } = await import('./ContextWindowLayout');
const apis = createWebAPIs();
const sdk = OpenCode.make({ baseUrl: 'http://header.test', fetch: pending });

beforeEach(() => {
  headerHeight = 40;
  reported.length = 0;
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
});

for (const [name, layout] of [
  ['mini chat', <MiniChatLayout mode="draft" unavailable />],
  ['context panel', <ContextWindowLayout />],
] as const) test(`the ${name} window reports its header height at 100% and after scaling`, async () => {
  await act(async () => root.render(
    <SyncProvider sdk={sdk} directory="/repo">
      <RuntimeAPIProvider apis={apis}>
        <ThemeSystemProvider>
          <I18nProvider><TooltipProvider>{layout}</TooltipProvider></I18nProvider>
        </ThemeSystemProvider>
      </RuntimeAPIProvider>
    </SyncProvider>,
  ));
  expect(reported).toEqual([40]);

  headerHeight = 60;
  await act(async () => headerObservers.forEach((notify) => notify()));
  expect(reported).toEqual([40, 60]);
});
