import { afterAll, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { OpenCode } from '@opencode/client';

const realFetch = globalThis.fetch;
globalThis.fetch = async (request) => {
  const url = new URL(request instanceof Request ? request.url : String(request), 'http://localhost/');
  return Response.json(url.pathname === '/api/location' ? { directory: '/repo', project: { directory: '/repo' } } : []);
};
const browser = new Window({ url: 'http://localhost/' });
browser.document.write('<!doctype html><html><head></head><body></body></html>');
Object.assign(globalThis, {
  window: browser, document: browser.document, navigator: browser.navigator,
  localStorage: browser.localStorage, sessionStorage: browser.sessionStorage, HTMLElement: browser.HTMLElement,
  Element: browser.Element, Node: browser.Node, Text: browser.Text, SVGElement: browser.SVGElement, Event: browser.Event,
  customElements: browser.customElements, MutationObserver: browser.MutationObserver, DOMParser: browser.DOMParser,
  CustomEvent: browser.CustomEvent, ResizeObserver: browser.ResizeObserver, IntersectionObserver: browser.IntersectionObserver,
  requestAnimationFrame: browser.requestAnimationFrame.bind(browser), cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
});
Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', { configurable: true, value: true });

const { preloadMarkdownRenderer, loadMarkdownRendererModule } = await import('./markdownRendererLoader');
const { I18nProvider } = await import('@/lib/i18n');
const { ThemeSystemContext } = await import('@/contexts/theme-system-context');
const { getDefaultTheme } = await import('@/lib/theme/themes');
const { SyncRuntimeContext } = await import('@/sync/sync-runtime-context');
const { ChildStoreManager } = await import('@/sync/child-store');
const { SessionMessageLoader } = await import('@/sync/session-message-loader');
const { getRuntimeKey } = await import('@/lib/runtime-switch');
const { opencodeClient } = await import('@/lib/opencode/client');

const childStores = new ChildStoreManager();
const runtimeKey = getRuntimeKey();
const runtime = {
  childStores,
  runtimeKey,
  sdk: OpenCode.make({ baseUrl: browser.location.origin, fetch: globalThis.fetch }),
  messageLoader: new SessionMessageLoader(childStores, { sdk: opencodeClient, runtimeKey }),
  currentDirectory: { get: () => '/repo', subscribe: () => () => undefined },
};

const host = document.createElement('div');
document.body.append(host);
const root = createRoot(host);
afterAll(async () => {
  await act(() => root.unmount());
  runtime.messageLoader.dispose();
  childStores.disposeAll();
  browser.happyDOM.abort();
  globalThis.fetch = realFetch;
});

test('the first commit of a reply already holds its block and the space of its diagram', async () => {
  await preloadMarkdownRenderer();
  const { MarkdownContent } = await loadMarkdownRendererModule();
  // SAFETY: Markdown reads only `currentTheme` from the theme system.
  const themeSystem = { currentTheme: getDefaultTheme(false) } as React.ContextType<typeof ThemeSystemContext>;
  const content = [
    '```openui-lang', 'root = Stack([rows])', 'rows = Table(["Chat"], [["Long"]])', '```', '',
    '```mermaid', 'flowchart LR', '  A --> B', '```',
  ].join('\n');
  let first = '';
  const Probe = () => {
    React.useLayoutEffect(() => { first ||= host.innerHTML; });
    return null;
  };
  await act(async () => root.render(
    <I18nProvider>
      <ThemeSystemContext.Provider value={themeSystem}>
        <SyncRuntimeContext.Provider value={runtime}>
          <MarkdownContent content={content} directory="/repo" uiBlocks enableFileReferences={false} />
          <Probe />
        </SyncRuntimeContext.Provider>
      </ThemeSystemContext.Provider>
    </I18nProvider>,
  ));
  expect(first).toContain('Long');
  expect(first).not.toContain('root = Stack');
  expect(first).toContain('data-streamdown="mermaid-viewport"');
});
