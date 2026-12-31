/**
 * A closed context zone skips its rendering (`content-visibility: hidden`),
 * but a page agents drive lives in that zone: skipped, it cannot be captured,
 * and one created there has no size. Whether Chromium then draws the page is
 * only observable in the desktop app; this test pins when the card is skipped.
 */
import { plugin } from 'bun';
import { afterAll, afterEach, expect, setSystemTime, test } from 'bun:test';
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
// The idle sweep of agent tabs runs on an interval; the test runs it by hand.
const intervals: Array<() => void> = [];
Object.defineProperty(browser, 'setInterval', { value: (callback: () => void) => intervals.push(callback) });
Object.defineProperty(browser, 'clearInterval', { value: () => undefined });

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
  ResizeObserver: browser.ResizeObserver,
  requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
  cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
  getComputedStyle: browser.getComputedStyle.bind(browser),
  fetch: pending,
  IS_REACT_ACT_ENVIRONMENT: true,
})) {
  Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
}
Object.assign(browser, { __OPENCHAMBER_DESKTOP__: { invoke: async () => null } });

const { createRoot } = await import('react-dom/client');
const { I18nProvider } = await import('@/lib/i18n');
const { SyncProvider } = await import('@/sync/sync-context');
const { TooltipProvider } = await import('@/components/ui/tooltip');
const { RuntimeAPIProvider } = await import('@/contexts/RuntimeAPIProvider');
const { ThemeSystemProvider } = await import('@/contexts/ThemeSystemContext');
const { createWebAPIs } = await import('../../../../browser/src/api');
const { openBrowserTabForSession } = await import('@/lib/browser/controlClient');
const { useUIStore } = await import('@/stores/useUIStore');
const { useDirectoryStore } = await import('@/stores/useDirectoryStore');
const { ContextPanel } = await import('../ContextPanel');
const { ContextSurfacePanes } = await import('../ContextSurfacePanes');
const { holdLayoutAnimation } = await import('@/lib/layoutAnimation');

const DIRECTORY = '/repo';
const apis = createWebAPIs();
const sdk = OpenCode.make({ baseUrl: 'http://panel.test', fetch: pending });
const { layoutAnimations } = useUIStore.getState();
let cleanup: (() => Promise<void>) | null = null;

afterEach(async () => {
  await cleanup?.();
  cleanup = null;
  setSystemTime();
  useUIStore.setState({ layoutAnimations });
});

afterAll(async () => {
  await browser.happyDOM.close();
});

const mount = async ({ desktop = true } = {}) => {
  if (desktop) Object.assign(browser, { __OPENCHAMBER_ELECTRON__: { runtime: 'electron' } });
  else Reflect.deleteProperty(browser, '__OPENCHAMBER_ELECTRON__');
  useUIStore.setState({ contextPanelByDirectory: {}, contextSurfaceZones: {} });
  useDirectoryStore.setState({ currentDirectory: DIRECTORY });
  intervals.length = 0;
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => root.render(
    <SyncProvider sdk={sdk} directory={DIRECTORY}>
      <RuntimeAPIProvider apis={apis}>
        <ThemeSystemProvider>
          <I18nProvider><TooltipProvider>
            <ContextPanel zone="left" />
            <ContextPanel zone="right" />
            <ContextSurfacePanes />
          </TooltipProvider></I18nProvider>
        </ThemeSystemProvider>
      </RuntimeAPIProvider>
    </SyncProvider>,
  ));
  cleanup = async () => {
    await act(async () => root.unmount());
    host.remove();
  };
  return (zone: 'left' | 'right') => {
    const card = host.querySelector<HTMLElement>(`[data-context-zone="${zone}"] [data-zone-card]`);
    if (!card) throw new Error(`no ${zone} card`);
    return card.style.contentVisibility === 'hidden' ? 'skipped' : 'rendered';
  };
};

const agentOpens = async (url: string, directory = DIRECTORY): Promise<string> => {
  let tabId: string | null = null;
  await act(async () => { tabId = openBrowserTabForSession(url, { directory, sessionId: 'ses_1' }); });
  if (!tabId) throw new Error('no tab opened');
  return tabId;
};

const close = (tabId: string) => act(async () => useUIStore.getState().closeContextPanelTab(DIRECTORY, tabId));

test('a closed zone is rendered only while a loaded browser page sits in it', async () => {
  const card = await mount();
  expect(card('right')).toBe('skipped');

  const first = await agentOpens('https://one.test/');
  const second = await agentOpens('https://two.test/');
  expect(useUIStore.getState().contextPanelByDirectory[DIRECTORY]?.isOpen).toBe(false);
  expect(card('right')).toBe('rendered');
  expect(card('left')).toBe('skipped');

  await close(first);
  expect(card('right')).toBe('rendered');
  await close(second);
  expect(card('right')).toBe('skipped');

  await agentOpens('https://elsewhere.test/', '/other-project');
  expect(card('right')).toBe('rendered');
});

test('the rendered card is the one of the zone that holds the browser', async () => {
  const card = await mount();
  await agentOpens('https://one.test/');

  await act(async () => useUIStore.getState().moveContextSurfaceToZone('browser', 'left'));
  expect(card('left')).toBe('rendered');
  expect(card('right')).toBe('skipped');
});

test('a host that cannot drive a page skips the closed zone with a loaded tab', async () => {
  const card = await mount({ desktop: false });
  await agentOpens('https://one.test/');
  expect(card('right')).toBe('skipped');
});

test('a closed zone is skipped for a browser tab that sleeps', async () => {
  const card = await mount();
  // Restored from an earlier run: in the store, not loaded.
  await act(async () => { useUIStore.getState().openAgentBrowserTab(DIRECTORY, 'https://restored.test/', 'ses_1'); });
  expect(card('right')).toBe('skipped');

  await agentOpens('https://one.test/');
  expect(card('right')).toBe('rendered');

  setSystemTime(Date.now() + 31 * 60_000);
  await act(async () => intervals.forEach((run) => run()));
  expect(card('right')).toBe('skipped');
});

test('a zone drops its clip only while it is closed at rest', async () => {
  await mount();
  // The panel's own spring runs instantly; the test holds the layout itself.
  await act(async () => useUIStore.setState({ layoutAnimations: false }));
  const clip = () => {
    const style = document.querySelector<HTMLElement>('[data-context-zone="left"]')?.style;
    return `${style?.clipPath ?? ''}|${style?.overflowClipMargin ?? ''}`;
  };
  expect(clip()).toBe('none|0px');

  await act(async () => useUIStore.getState().moveContextSurfaceToZone('browser', 'left'));
  await act(async () => useUIStore.getState().openContextSurface(DIRECTORY, 'browser'));
  expect(clip()).toBe('|');

  const release = holdLayoutAnimation();
  try {
    await act(async () => useUIStore.getState().closeContextZone(DIRECTORY, 'left'));
    expect(clip()).toBe('|');

    // The layout settles one frame after the last hold.
    await act(() => new Promise<void>((done) => { release(); requestAnimationFrame(() => done()); }));
    expect(clip()).toBe('none|0px');
  } finally {
    release();
  }
});

test('only a closed card that stays rendered has to be inert', async () => {
  const card = await mount();
  const inert = () => document.querySelector('[data-context-zone="right"] [data-zone-card]')?.hasAttribute('inert');
  expect(card('right')).toBe('skipped');
  expect(inert()).toBe(false);

  await agentOpens('https://one.test/');
  expect(card('right')).toBe('rendered');
  expect(inert()).toBe(true);
});

test('a closing card keeps its nodes and its own style, so assistive tools do not read its content again', async () => {
  await mount();
  await act(async () => useUIStore.setState({ layoutAnimations: false }));
  await act(async () => useUIStore.getState().moveContextSurfaceToZone('browser', 'left'));
  await act(async () => useUIStore.getState().openContextSurface(DIRECTORY, 'browser'));
  await act(() => new Promise<void>((done) => { requestAnimationFrame(() => done()); }));
  const panel = document.querySelector<HTMLElement>('[data-context-zone="left"]');
  const card = panel?.querySelector<HTMLElement>('[data-zone-card]');
  const shield = card?.querySelector('[data-zone-shield]');
  const nodes = [...(card?.childNodes ?? [])];
  const style = card?.getAttribute('style');
  expect(shield?.classList.contains('pointer-events-none')).toBe(true);

  const release = holdLayoutAnimation();
  try {
    await act(async () => useUIStore.getState().closeContextZone(DIRECTORY, 'left'));
    expect(shield?.classList.contains('pointer-events-none')).toBe(false);
    expect([...(card?.childNodes ?? [])]).toEqual(nodes);
    expect(card?.getAttribute('style')).toBe(style);
    expect(panel?.style.opacity).toBe('0');
  } finally {
    release();
  }
});
