import React, { act } from 'react';
import { expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { changed, createRepositoriesServer, status } from '@/components/views/git/repositoriesServer.fixture';

// The Git panel and the walkthrough share one active repository: the one the
// panel made active is the one the walkthrough opens on and asks about.
test('the walkthrough is about the active repository and follows it to the next one', async () => {
  const root = '/walkthrough-repositories';
  const [api, web] = [`${root}/api`, `${root}/web`];
  const dom = new Window({ url: 'http://localhost' });
  const originals = new Map<string, PropertyDescriptor | undefined>();
  const globals = {
    window: dom, document: dom.document, navigator: dom.navigator, location: dom.location, localStorage: dom.localStorage,
    Element: dom.Element, HTMLElement: dom.HTMLElement, HTMLInputElement: dom.HTMLInputElement, Node: dom.Node,
    customElements: dom.customElements, CSSStyleSheet: dom.CSSStyleSheet,
    Event: dom.Event, CustomEvent: dom.CustomEvent, KeyboardEvent: dom.KeyboardEvent, MouseEvent: dom.MouseEvent,
    MutationObserver: dom.MutationObserver, ResizeObserver: dom.ResizeObserver,
    getComputedStyle: dom.getComputedStyle.bind(dom), requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom), IS_REACT_ACT_ENVIRONMENT: true,
  };
  for (const [name, value] of Object.entries(globals)) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  const server = createRepositoriesServer(root, [api, web], true, new Map([
    [root, status('main', [changed('README.md')])],
    [api, status('feature/api-routes', [changed('src/index.ts')])],
    [web, status('feature/web-theme', [changed('src/index.ts')])],
  ]), [], undefined);
  const originalFetch = globalThis.fetch;
  globalThis.fetch = Object.assign(server.respond, originalFetch);

  const { createRoot } = await import('react-dom/client');
  const { I18nProvider } = await import('@/lib/i18n');
  const { OpenCode } = await import('@opencode/client');
  const { SyncProvider } = await import('@/sync/sync-context');
  const sdk = OpenCode.make({ baseUrl: 'http://walkthrough-repositories.test', fetch: () => new Promise<Response>(() => undefined) });
  const { RuntimeAPIContext } = await import('@/contexts/runtimeAPIContext');
  const { createWebAPIs } = await import('../../../../browser/src/api/index');
  const { useGitStore } = await import('@/stores/useGitStore');
  const { WalkthroughView } = await import('./WalkthroughView');

  const container = document.createElement('div');
  document.body.append(container);
  const reactRoot = createRoot(container);
  const frame = () => act(async () => { await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined))); });
  const until = async (reached: () => boolean) => {
    const deadline = performance.now() + 20_000;
    while (!reached() && performance.now() < deadline) await frame();
    expect(reached()).toBe(true);
  };
  const askedAbout = () => [...new Set(server.requests.filter((request) => request.startsWith('/api/walkthrough ')).map((request) => request.slice('/api/walkthrough '.length)))];
  const named = () => container.querySelector('button[aria-label="Select a repository..."]')?.textContent ?? null;
  try {
    await act(async () => { useGitStore.getState().selectNestedRepo(root, api); });
    await act(async () => {
      reactRoot.render(<SyncProvider sdk={sdk} directory={root}><I18nProvider><RuntimeAPIContext.Provider value={createWebAPIs()}>
        <WalkthroughView directory={root} />
      </RuntimeAPIContext.Provider></I18nProvider></SyncProvider>);
    });
    await until(() => askedAbout().length > 0 && named() === 'api');
    expect(askedAbout()).toEqual(['/api']);

    server.requests.length = 0;
    await act(async () => { useGitStore.getState().selectNestedRepo(root, web); });
    await until(() => askedAbout().length > 0 && named() === 'web');
    expect(askedAbout()).toEqual(['/web']);
  } finally {
    await act(async () => reactRoot.unmount());
    globalThis.fetch = originalFetch;
    await dom.happyDOM.abort();
    for (const [name, value] of originals) {
      if (value) Object.defineProperty(globalThis, name, value);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
}, 60_000);
