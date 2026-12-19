import React, { act } from 'react';
import { expect, test } from 'bun:test';
import { Window } from 'happy-dom';

import type { DirectoryListResult } from '@/lib/api/types';

const PROJECT = '/repo';
const FILE = '/repo/notes/a.txt';

test('the file tree\'s row menu on desktop lists Copy path, Copy relative path and the rest of the file actions in one order', async () => {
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
  const { createWebAPIs } = await import('../../../../web/src/api/index');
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
      listDirectory: (path: string): Promise<DirectoryListResult> => listing.then(() => ({ directory: path, entries: [{ name: 'a.txt', path: FILE, isDirectory: false }] })),
    },
  };
  useSessionUIStore.getState().openNewSessionDraft({ directoryOverride: PROJECT });

  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(
      <SyncProvider sdk={sdk} directory={PROJECT}>
        <I18nProvider><RuntimeAPIContext.Provider value={apis}><SidebarFilesTree /></RuntimeAPIContext.Provider></I18nProvider>
      </SyncProvider>,
    ));
    await act(async () => { listDirectory(); await listing; });
    const rowMenu = [...container.querySelectorAll<HTMLButtonElement>('button[aria-label="More actions"]')].find((button) => button.closest('li')?.textContent?.includes('a.txt'));
    if (!rowMenu) throw new Error('The file\'s row menu button is not rendered');
    await act(async () => rowMenu.click());
    const menu = document.querySelector('[role=menu]');
    const items = [...(menu?.querySelectorAll('[role=menuitem]') ?? [])].map((item) => item.textContent?.trim());
    expect(items).toEqual(['Rename', 'Copy Path', 'Copy Relative Path', 'Download', 'Delete']);
  } finally {
    await act(async () => root.unmount());
    container.remove();
    globalThis.fetch = originalFetch;
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
});
