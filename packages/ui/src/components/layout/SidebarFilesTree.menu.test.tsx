import React, { act } from 'react';
import { expect, test } from 'bun:test';
import { Window } from 'happy-dom';

import type { DirectoryListResult } from '@/lib/api/types';

const PROJECT = '/repo';
const FILE = '/repo/notes/a.txt';

test('the file tree\'s row menu on desktop lists Copy path, Copy relative path and the rest of the file actions in one order, with the default and installed apps in a submenu in the desktop app', async () => {
  const dom = new Window({ url: 'http://localhost' });
  const originals = new Map<string, PropertyDescriptor | undefined>();
  const globals = {
    window: dom, document: dom.document, navigator: dom.navigator, location: dom.location, localStorage: dom.localStorage,
    Element: dom.Element, HTMLElement: dom.HTMLElement, HTMLInputElement: dom.HTMLInputElement, Node: dom.Node,
    Event: dom.Event, CustomEvent: dom.CustomEvent, KeyboardEvent: dom.KeyboardEvent, MouseEvent: dom.MouseEvent,
    MutationObserver: dom.MutationObserver, ResizeObserver: dom.ResizeObserver,
    getComputedStyle: dom.getComputedStyle.bind(dom), requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom), IS_REACT_ACT_ENVIRONMENT: true,
  };
  for (const [name, value] of Object.entries(globals)) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  for (const name of ['offsetHeight', 'offsetWidth', 'clientHeight', 'clientWidth']) {
    Object.defineProperty(dom.HTMLElement.prototype, name, { configurable: true, get: () => 600 });
  }
  const originalFetch = globalThis.fetch;
  globalThis.fetch = Object.assign(async () => new Promise<Response>(() => {}), originalFetch);

  const { createRoot } = await import('react-dom/client');
  const { I18nProvider } = await import('@/lib/i18n');
  const { RuntimeAPIContext } = await import('@/contexts/runtimeAPIContext');
  const { createWebAPIs } = await import('../../../browser/src/api/index');
  const { useSessionUIStore } = await import('@/sync/session-ui-store');
  const { SyncProvider } = await import('@/sync/sync-context');
  const { OpenCode } = await import('@opencode/client');
  const { SidebarFilesTree } = await import('./SidebarFilesTree');
  const sdk = OpenCode.make({ baseUrl: 'http://tree.test', fetch: () => new Promise<Response>(() => undefined) });
  const web = createWebAPIs();
  let listDirectory!: () => void;
  const listing = new Promise<void>((resolve) => { listDirectory = resolve; });
  const apis = {
    ...web,
    files: {
      ...web.files,
      getFileManager: async () => 'finder' as const,
      listDirectory: (path: string): Promise<DirectoryListResult> => listing.then(() => ({ directory: path, entries: [{ name: 'a.txt', path: FILE, isDirectory: false }] })),
    },
  };
  useSessionUIStore.getState().openNewSessionDraft({ directoryOverride: PROJECT });

  const container = document.createElement('div');
  document.body.append(container);
  let root = createRoot(container);
  const labels = (menu: Element | null | undefined) => [...(menu?.querySelectorAll('[role=menuitem]') ?? [])].map((item) => item.textContent?.trim());
  const openRowMenu = async () => {
    await act(async () => root.render(
      <SyncProvider sdk={sdk} directory={PROJECT}>
        <I18nProvider><RuntimeAPIContext.Provider value={apis}><SidebarFilesTree /></RuntimeAPIContext.Provider></I18nProvider>
      </SyncProvider>,
    ));
    await act(async () => { listDirectory(); await listing; });
    const rowMenu = [...container.querySelectorAll<HTMLButtonElement>('button[aria-label="More actions"]')].find((button) => button.closest('li')?.textContent?.includes('a.txt'));
    if (!rowMenu) throw new Error('The file\'s row menu button is not rendered');
    await act(async () => rowMenu.click());
    return document.querySelector('[role=menu]');
  };
  try {
    expect(labels(await openRowMenu())).toEqual(['Rename', 'Copy Path', 'Copy Relative Path', 'Download', 'Delete']);
    await act(async () => root.unmount());

    const opened: Array<string | undefined> = [];
    Object.assign(dom, {
      __OPENCHAMBER_ELECTRON__: { runtime: 'electron' },
      __OPENCHAMBER_LOCAL_ORIGIN__: 'http://localhost',
      __OPENCHAMBER_API_BASE_URL__: 'http://localhost',
      __OPENCHAMBER_DESKTOP__: { invoke: async (command: string, args?: { path?: string }) => {
        if (command === 'desktop_open_path') opened.push(args?.path);
        return command === 'desktop_get_installed_apps' ? { apps: [{ name: 'Visual Studio Code' }], hasCache: true, isCacheStale: false } : null;
      } },
    });
    root = createRoot(container);
    const menu = await openRowMenu();
    expect(labels(menu)).toEqual(['Rename', 'Copy Path', 'Copy Relative Path', 'Save', 'Reveal in Finder', 'Open in desktop app', 'Delete']);
    // The browser render above already initialized the apps store; this event makes it scan again, as at app start.
    await act(async () => { window.dispatchEvent(new Event('openchamber:app-ready')); });
    const trigger = menu?.querySelector<HTMLElement>('[aria-haspopup=menu]');
    await act(async () => trigger?.click());
    const defaultApp = [...document.querySelectorAll<HTMLElement>('[role=menuitem]')].find((item) => item.textContent?.trim() === 'Open in default app');
    if (!defaultApp) throw new Error('The submenu does not list the default app');
    expect(labels(defaultApp.closest('[role=menu]'))).toContain('VS Code');
    await act(async () => defaultApp.click());
    expect(opened).toEqual([FILE]);
  } finally {
    await act(async () => root.unmount());
    container.remove();
    globalThis.fetch = originalFetch;
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
}, 30_000);
