import { afterAll, expect, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { Window } from 'happy-dom';

const browser = new Window({ url: 'http://localhost/' });
Object.assign(globalThis, {
  window: browser, document: browser.document, Event: browser.Event, CustomEvent: browser.CustomEvent, navigator: browser.navigator,
  localStorage: browser.localStorage, sessionStorage: browser.sessionStorage,
  HTMLElement: browser.HTMLElement, HTMLAnchorElement: browser.HTMLAnchorElement,
  Element: browser.Element, Node: browser.Node, Text: browser.Text,
  SVGElement: browser.SVGElement, customElements: browser.customElements,
  MutationObserver: browser.MutationObserver, DOMParser: browser.DOMParser,
  XMLSerializer: browser.XMLSerializer, IntersectionObserver: browser.IntersectionObserver,
  ResizeObserver: browser.ResizeObserver, IS_REACT_ACT_ENVIRONMENT: true,
});
const realFetch = globalThis.fetch;
globalThis.fetch = async (input) => {
  const url = String(input);
  if (url.includes('/api/fs/stat')) return Response.json({ path: '/repo/src/app.ts', isFile: true });
  return Response.json([]);
};

const { useOpenTappedMarkdownFile } = await import('./useMarkdownFileLink');
const { MarkdownPresentationContext } = await import('@/components/chat/markdown/MarkdownPresentationContext');
const { DedicatedMobileAppProvider } = await import('@/apps/mobileAppContext');

let opened = 0;
const actions = { openChanges: () => undefined, openFiles: () => { opened += 1; }, openSourceBoard: () => undefined, openPlan: () => undefined, openReceivedPage: () => undefined };

let openTapped: ReturnType<typeof useOpenTappedMarkdownFile> = async () => {};
const Probe: React.FC = () => { openTapped = useOpenTappedMarkdownFile(); return null; };

const host = document.createElement('div');
document.body.append(host);
const root = createRoot(host);
afterAll(async () => {
  await act(() => root.unmount());
  browser.happyDOM.abort();
  globalThis.fetch = realFetch;
});

test('openTapped honours a boolean-returning isActive predicate passed by callers', async () => {
  // SAFETY: the hooks under test read only `directory` from the presentation; no other field is reached.
  await act(() => root.render(
    <MarkdownPresentationContext.Provider value={{ directory: '/repo' } as never}>
      <DedicatedMobileAppProvider actions={actions}><Probe /></DedicatedMobileAppProvider>
    </MarkdownPresentationContext.Provider>));
  // A widening guard: the native markdown engine calls back with `() => boolean`.
  await act(async () => { await openTapped('src/app.ts', () => false); });
  expect(opened).toBe(0);
  await act(async () => { await openTapped('src/app.ts', () => true); });
  expect(opened).toBe(1);
});
