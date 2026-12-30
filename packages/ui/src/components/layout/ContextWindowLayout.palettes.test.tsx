import { plugin } from 'bun';
import { afterAll, afterEach, beforeEach, expect, test } from 'bun:test';
import React, { act } from 'react';
import type { Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import type { FileContentSearchMatch } from '@/lib/api/types';

plugin({ name: 'vite-worker-url', setup(build) {
  build.onLoad({ filter: /\?worker&url$/ }, () => ({ contents: 'export default "";', loader: 'js' }));
} });

const browser = new Window({ url: 'http://localhost/?contextWindow=owner-window-1234' });
const pending = () => new Promise<Response>(() => undefined);
const descriptors = new Map<string, PropertyDescriptor | undefined>();
for (const [key, value] of Object.entries({
  window: browser, document: browser.document, navigator: browser.navigator, location: browser.location,
  localStorage: browser.localStorage, Event: browser.Event, CustomEvent: browser.CustomEvent, KeyboardEvent: browser.KeyboardEvent,
  Element: browser.Element, HTMLElement: browser.HTMLElement, SVGElement: browser.SVGElement, Node: browser.Node, Text: browser.Text,
  Document: browser.Document, DocumentFragment: browser.DocumentFragment, ShadowRoot: browser.ShadowRoot,
  customElements: browser.customElements, MutationObserver: browser.MutationObserver, ResizeObserver: browser.ResizeObserver,
  matchMedia: browser.matchMedia.bind(browser), getComputedStyle: browser.getComputedStyle.bind(browser),
  requestAnimationFrame: browser.requestAnimationFrame.bind(browser), cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
  fetch: pending, IS_REACT_ACT_ENVIRONMENT: true,
})) {
  descriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
}

const { createRoot } = await import('react-dom/client');
const { OpenCode } = await import('@opencode/client');
const { I18nProvider } = await import('@/lib/i18n');
const { TooltipProvider } = await import('@/components/ui/tooltip');
const { SyncProvider } = await import('@/sync/sync-context');
const { RuntimeAPIProvider } = await import('@/contexts/RuntimeAPIProvider');
const { ThemeSystemProvider } = await import('@/contexts/ThemeSystemContext');
const { createWebAPIs } = await import('../../../../web/src/api');
const { shortcutRegistry } = await import('@/lib/shortcuts');
const { usePaletteShortcuts } = await import('@/hooks/usePaletteShortcuts');
const { useContextWindowStore } = await import('@/lib/contextWindow/store');
const { useSourceControlAuthStore } = await import('@/stores/useSourceControlAuthStore');
const { shownContextModes } = await import('@/lib/workspace/zones');
const { useProjectsStore } = await import('@/stores/useProjectsStore');
const { useUIStore } = await import('@/stores/useUIStore');
const { ContextWindowLayout } = await import('./ContextWindowLayout');

const match: FileContentSearchMatch = {
  path: '/repo/a.ts', relativePath: 'a.ts', line: 3, column: 2, text: ' needle', ranges: [[1, 7]], cutStart: false,
};
const webAPIs = createWebAPIs();
const apis = { ...webAPIs, files: {
  ...webAPIs.files,
  statFile: async (path: string) => ({ path, isFile: true, size: 20 }),
  readFile: async (path: string) => ({ path, content: 'one\ntwo\n needle\n' }),
  searchContents: async () => ({ status: 'ok' as const, matches: [match], stopped: null }),
} };
const sdk = OpenCode.make({ baseUrl: 'http://palette.test', fetch: pending });
const originalUI = useUIStore.getState();
const originalProjects = useProjectsStore.getState();
const originalContextWindow = useContextWindowStore.getState();
let root: Root;

const render = (content: React.ReactNode) => act(async () => root.render(
  <SyncProvider sdk={sdk} directory="/repo">
    <RuntimeAPIProvider apis={apis}>
      <ThemeSystemProvider><I18nProvider><TooltipProvider>{content}</TooltipProvider></I18nProvider></ThemeSystemProvider>
    </RuntimeAPIProvider>
  </SyncProvider>,
));

/** Resolves when the element is mounted, however long its import takes. React renders on its own meanwhile, outside act. */
const mounted = async (selector: string): Promise<HTMLElement> => {
  const read = () => document.querySelector<HTMLElement>(selector);
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: false });
  try {
    return read() ?? await new Promise<HTMLElement>((resolve) => {
      const observer = new MutationObserver(() => {
        const element = read();
        if (!element) return;
        observer.disconnect();
        resolve(element);
      });
      observer.observe(document.body, { childList: true, subtree: true });
    });
  } finally {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  }
};

const MainWindowShortcuts: React.FC = () => {
  usePaletteShortcuts();
  return null;
};

beforeEach(() => {
  useProjectsStore.setState({ projects: [{ id: 'repo', path: '/repo' }], activeProjectId: 'repo' });
  useContextWindowStore.setState({ followedDirectory: '/repo' });
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  useUIStore.setState(originalUI, true);
  useProjectsStore.setState(originalProjects, true);
  useContextWindowStore.setState(originalContextWindow, true);
  document.body.replaceChildren();
});

afterAll(async () => {
  await browser.happyDOM.close();
  for (const [key, descriptor] of descriptors) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
});

test('the panel window registers only the palette shortcuts that open in it', async () => {
  useUIStore.setState({ overviewFeatureAvailable: true });
  await render(<MainWindowShortcuts />);
  const paletteActions = [...shortcutRegistry.actionIds()];
  expect(paletteActions).toContain('open_archive');
  expect(paletteActions).toContain('open_overview');

  await render(<ContextWindowLayout />);
  const registered = new Set(shortcutRegistry.actionIds());
  expect(paletteActions.filter((id) => registered.has(id)).sort()).toEqual([
    'find_in_files', 'open_notes', 'open_todos', 'show_context_usage',
  ]);
});

test('a forwarded Tracker key opens Tracker until every account is known to be missing', () => {
  const account = { provider: 'github', instance: 'github.com' };
  const auth = useSourceControlAuthStore.getState();
  const shownAfterKey = () => {
    useUIStore.setState({ contextPanelByDirectory: {} });
    useUIStore.getState().openContextSurface('/repo', 'pr');
    const state = useUIStore.getState();
    return [...shownContextModes(state.contextPanelByDirectory['/repo'], state.contextSurfaceZones)];
  };
  try {
    auth.resetForRuntimeSwitch();
    expect(shownAfterKey()).toEqual(['pr']);
    useSourceControlAuthStore.setState({ identities: [account], identitiesLoaded: true });
    expect(shownAfterKey()).toEqual(['pr']);
    auth.setStatus(account, { ...account, status: 'disconnected', connected: false, accounts: [] });
    expect(shownAfterKey()).toEqual([]);
    auth.setStatus(account, { ...account, status: 'connected', connected: true, user: { ...account, id: '1', username: 'user' }, accounts: [] });
    expect(shownAfterKey()).toEqual(['pr']);
  } finally {
    auth.resetForRuntimeSwitch();
  }
});

test('a forwarded Tracker key without an account leaves the panel alone, and toggles an open item', () => {
  useSourceControlAuthStore.setState({ identities: [], identitiesLoaded: true, entries: {} });
  useUIStore.setState({ contextPanelByDirectory: {} });
  const ui = useUIStore.getState();
  const shown = () => {
    const state = useUIStore.getState();
    return [...shownContextModes(state.contextPanelByDirectory['/repo'], state.contextSurfaceZones)];
  };
  ui.openContextSurface('/repo', 'git');
  ui.openContextSurface('/repo', 'pr');
  expect(shown()).toEqual(['git']);

  ui.openTrackerItem('/repo', { key: 'linear:ENG-1', url: 'https://linear.app/acme/issue/ENG-1', label: 'ENG-1', targetDirectory: null });
  expect(shown()).toEqual(['pr']);
  ui.openContextSurface('/repo', 'pr');
  expect(shown()).toEqual([]);
  ui.openContextSurface('/repo', 'pr');
  expect(shown()).toEqual(['pr']);
});

test('find in files opens over the panel window and a match opens at its line there', async () => {
  await render(<ContextWindowLayout />);
  // The file view itself is not under test: record the open instead of mounting an editor.
  const opened: unknown[] = [];
  useUIStore.setState({ openContextFileAtLine: (...args) => { opened.push(args); } });

  await act(async () => { expect(shortcutRegistry.invoke('find_in_files')).toBe(true); });
  const input = await mounted('[data-slot="command-input"]');
  const setValue = Object.getOwnPropertyDescriptor(browser.HTMLInputElement.prototype, 'value')?.set;
  await act(async () => {
    setValue?.call(input, 'needle');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const row = await mounted('[data-slot="command-item"]');
  const closed = new Promise<void>((resolve) => {
    const unsubscribe = useUIStore.subscribe((state) => {
      if (state.isFileContentSearchOpen) return;
      unsubscribe();
      resolve();
    });
  });
  await act(async () => { row.click(); await closed; });
  expect(opened).toEqual([['/repo', '/repo/a.ts', 3, 2, { preview: true }]]);
});
