import { afterAll, expect, test } from 'bun:test';
import React, { act } from 'react';
import { Window } from 'happy-dom';
import { OpenCode } from '@opencode/client';

import type { ToolPart } from '@/lib/opencode/model';
import type { ChatSurfaceMode } from '@/components/chat/chatSurfaceContextValue';

const realFetch = globalThis.fetch;
globalThis.fetch = async (request) => {
  const url = new URL(request instanceof Request ? request.url : String(request), 'http://localhost/');
  return Response.json(url.pathname === '/api/location' ? { directory: '/repo', project: { directory: '/repo' } } : []);
};

const browser = new Window({ url: 'http://localhost/' });
browser.document.write('<!doctype html><html><head></head><body></body></html>');
Object.assign(globalThis, {
  window: browser,
  document: browser.document,
  navigator: browser.navigator,
  localStorage: browser.localStorage,
  sessionStorage: browser.sessionStorage,
  Node: browser.Node,
  Element: browser.Element,
  HTMLElement: browser.HTMLElement,
  SVGElement: browser.SVGElement,
  Event: browser.Event,
  CustomEvent: browser.CustomEvent,
  MessageEvent: browser.MessageEvent,
  MutationObserver: browser.MutationObserver,
  ResizeObserver: browser.ResizeObserver,
  IntersectionObserver: browser.IntersectionObserver,
  DOMParser: browser.DOMParser,
  getComputedStyle: browser.getComputedStyle.bind(browser),
  requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
  cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
});
Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', { configurable: true, value: true });

const { createRoot } = await import('react-dom/client');
const { I18nProvider } = await import('@/lib/i18n');
const { TooltipProvider } = await import('@/components/ui/tooltip');
const { ThemeSystemContext } = await import('@/contexts/theme-system-context');
const { getDefaultTheme } = await import('@/lib/theme/themes');
const { SyncRuntimeContext } = await import('@/sync/sync-runtime-context');
const { ChildStoreManager } = await import('@/sync/child-store');
const { SessionMessageLoader } = await import('@/sync/session-message-loader');
const { getRuntimeKey } = await import('@/lib/runtime-switch');
const { opencodeClient } = await import('@/lib/opencode/client');
const { ChatSurfaceProvider } = await import('@/components/chat/ChatSurfaceContext');
const { createMeasuredHeights } = await import('@/lib/measuredHeights');
createMeasuredHeights('openchamber.page-heights.v1').set('part-canvas', 321);
browser.dispatchEvent(new browser.Event('pagehide'));
const { ShownPage } = await import('./HtmlRenderFrame');

const childStores = new ChildStoreManager();
const runtimeKey = getRuntimeKey();
const runtime = {
  childStores,
  runtimeKey,
  sdk: OpenCode.make({ baseUrl: browser.location.origin, fetch: globalThis.fetch }),
  messageLoader: new SessionMessageLoader(childStores, { sdk: opencodeClient, runtimeKey }),
  currentDirectory: { get: () => '/repo', subscribe: () => () => undefined },
};

const part: ToolPart = {
  id: 'part-canvas',
  sessionID: 'ses-1',
  messageID: 'msg-1',
  type: 'tool',
  tool: 'openchamber_render',
  callID: 'call-canvas',
  state: {
    status: 'completed',
    input: { title: 'Report Page', html: '<p>Report</p>' },
    output: 'ok',
    metadata: { openchamber: { ok: true } },
    time: { start: 0, end: 1 },
  },
};

const withFrame = async (mode: ChatSurfaceMode, background: string, check: (frame: HTMLIFrameElement, showChat: (shown: boolean) => Promise<void>) => void | Promise<void>) => {
  const theme = getDefaultTheme(true);
  // SAFETY: Theme consumers in ShownPage read only `currentTheme`.
  const themeSystem = {
    currentTheme: { ...theme, colors: { ...theme.colors, surface: { ...theme.colors.surface, background } } },
  } as React.ContextType<typeof ThemeSystemContext>;
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  // A chat the user leaves stays mounted in a hidden Activity, as KeepAlive keeps it.
  const showChat = (shown: boolean) => act(async () => root.render(
      <I18nProvider>
        <ThemeSystemContext.Provider value={themeSystem}>
          <TooltipProvider>
            <SyncRuntimeContext.Provider value={runtime}>
              <React.Activity mode={shown ? 'visible' : 'hidden'}>
                <ChatSurfaceProvider mode={mode}><ShownPage part={part} /></ChatSurfaceProvider>
              </React.Activity>
            </SyncRuntimeContext.Provider>
          </TooltipProvider>
        </ThemeSystemContext.Provider>
      </I18nProvider>,
  ));
  try {
    await showChat(true);
    const frame = container.querySelector('iframe');
    if (!frame) throw new Error('Expected iframe');
    await check(frame, showChat);
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
};

afterAll(async () => {
  runtime.messageLoader.dispose();
  childStores.disposeAll();
  await browser.happyDOM.abort();
  globalThis.fetch = realFetch;
});

test('a /btw page sits on an opaque canvas when the theme background has alpha', async () => {
  await withFrame('peek', '#10141880', (frame) => {
    expect(frame.style.backgroundColor).toBe('#101418');
    expect(frame.className).not.toContain('rounded');
  });
});

test('a page in the regular chat keeps its transparent frame', async () => {
  await withFrame('default', '#10141880', (frame) => {
    expect(frame.style.backgroundColor).toBe('');
    expect(frame.className).toBe('block size-full border-0 bg-transparent');
  });
});

test('the chat keeps a page\'s height while the page tries a taller frame', async () => {
  await withFrame('default', '#101418', (frame) => {
    const box = frame.closest<HTMLElement>('[data-html-render]');
    const report = (type: string, height: number) => act(() => {
      window.dispatchEvent(new MessageEvent('message', { data: { type: `openchamber:html-render:${type}`, height }, source: frame.contentWindow }));
    });

    report('try-size', 700);
    expect(frame.style.height).toBe('700px');
    expect(box?.style.height).toBe('321px');
    expect(box?.className).toContain('overflow-clip');

    report('size', 321);
    expect(frame.style.height).toBe('');
    expect(box?.style.height).toBe('321px');
    expect(box?.className).not.toContain('overflow-clip');
  });
});

test('a page measured before a window reload takes its height at once', async () => {
  await withFrame('default', '#101418', (frame) => {
    expect(frame.closest<HTMLElement>('[data-html-render]')?.style.height).toBe('321px');
  });
});

// Last, because it saves another height for the page the tests above share.
test('a height the page sent while its chat was hidden is asked for again when the chat returns', async () => {
  await withFrame('default', '#101418', async (frame, showChat) => {
    const page = frame.contentWindow;
    if (!page) throw new Error('Expected a page window');
    const sendHeight = () => window.dispatchEvent(new MessageEvent('message', { data: { type: 'openchamber:html-render:size', height: 767 }, source: page }));
    // The page repeats a height only when asked.
    page.postMessage = (message: { type?: string }) => {
      if (message.type === 'openchamber:html-render:report-size') sendHeight();
    };
    const box = frame.closest<HTMLElement>('[data-html-render]');

    await showChat(false);
    sendHeight();
    expect(box?.style.height).toBe('321px');

    await showChat(true);
    expect(box?.style.height).toBe('767px');
  });
});
