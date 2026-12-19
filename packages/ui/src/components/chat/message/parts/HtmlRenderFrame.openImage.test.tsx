import { afterAll, describe, expect, test } from 'bun:test';
import React, { act } from 'react';
import { Window } from 'happy-dom';
import { OpenCode } from '@opencode/client';

import type { ToolPart } from '@/lib/opencode/model';
import { isSvgPicture, savedPictureName } from '@/lib/pictureActions';
import type { ToolPopupContent } from '../types';

const fetch = async (request: Request | URL | string) => {
  const url = new URL(request instanceof Request ? request.url : String(request), 'http://localhost/');
  if (url.pathname === '/api/location') {
    return Response.json({ directory: '/repo', project: { directory: '/repo' } });
  }
  return Response.json([]);
};

const browser = new Window({ url: 'http://localhost/' });
browser.document.write('<!doctype html><html><head></head><body></body></html>');
const globals = {
  window: browser,
  document: browser.document,
  navigator: browser.navigator,
  localStorage: browser.localStorage,
  sessionStorage: browser.sessionStorage,
  Node: browser.Node,
  Element: browser.Element,
  HTMLElement: browser.HTMLElement,
  customElements: browser.customElements,
  SVGElement: browser.SVGElement,
  Text: browser.Text,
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
  IS_REACT_ACT_ENVIRONMENT: true,
  fetch,
};
const originals = new Map(Object.keys(globals).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
for (const [key, value] of Object.entries(globals)) {
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
}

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
// SAFETY: Theme consumers in ShownPage read only `currentTheme`.
const themeSystem = { currentTheme: getDefaultTheme(false) } as React.ContextType<typeof ThemeSystemContext>;

const mount = async (node: React.ReactNode) => {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const wrap = (element: React.ReactNode) => (
    <I18nProvider>
      <ThemeSystemContext.Provider value={themeSystem}>
        <TooltipProvider>
          <SyncRuntimeContext.Provider value={runtime}>
            {element}
          </SyncRuntimeContext.Provider>
        </TooltipProvider>
      </ThemeSystemContext.Provider>
    </I18nProvider>
  );
  await act(async () => root.render(wrap(node)));
  return {
    container,
    unmount: async () => {
      await act(async () => root.unmount());
      container.remove();
    },
  };
};

const renderPart = (callID: string, html: string): ToolPart => ({
  id: `part-${callID}`,
  sessionID: 'ses-1',
  messageID: 'msg-1',
  type: 'tool',
  tool: 'openchamber_render',
  callID,
  state: {
    status: 'completed',
    input: { title: 'Report Page', html },
    output: 'ok',
    metadata: { openchamber: { ok: true } },
    time: { start: 0, end: 1 },
  },
});

const PNG_DATA = 'data:image/png;base64,AA==';
const JPG_DATA = 'data:image/jpg;base64,/9j/AA==';
const AVIF_DATA = 'data:image/avif;base64,AAAA';

const setUserActivation = (active: boolean | undefined) => {
  Object.defineProperty(navigator, 'userActivation', {
    configurable: true,
    value: active === undefined ? undefined : { isActive: active, hasBeenActive: active },
  });
};

const postOpenImage = async (
  frame: HTMLIFrameElement,
  images: Array<{ src: string; title?: string }>,
  index = 0,
  source: typeof browser | HTMLIFrameElement['contentWindow'] = frame.contentWindow,
) => {
  await act(async () => {
    const event = new MessageEvent('message', {
      data: { type: 'openchamber:html-render:open-image', images, index },
    });
    Object.defineProperty(event, 'source', { value: source });
    window.dispatchEvent(event);
  });
};

afterAll(async () => {
  try {
    try {
      runtime.messageLoader.dispose();
    } finally {
      childStores.disposeAll();
    }
  } finally {
    try {
      await browser.happyDOM.abort();
    } finally {
      for (const [key, descriptor] of originals) {
        if (descriptor) Object.defineProperty(globalThis, key, descriptor);
        else Reflect.deleteProperty(globalThis, key);
      }
    }
  }
});

describe('HtmlRenderFrame open-image host gate and viewer handoff', () => {
  test('requires the sending frame to hold focus and userActivation when supported, then moves focus out of the frame so polling cannot reopen', async () => {
    const opened: Array<{ popup: ToolPopupContent; trigger?: HTMLElement }> = [];
    const view = await mount(
      <ShownPage
        part={renderPart('img-gate', '<p>images</p>')}
        onShowPopup={(popup, trigger) => opened.push({ popup, trigger })}
      />,
    );

    try {
      const frame = view.container.querySelector('iframe');
      if (!frame) throw new Error('Missing rendered iframe');
      const outsideInput = document.createElement('input');
      document.body.append(outsideInput);

      try {
        // Active userActivation elsewhere in the host document must not let an unfocused frame open the viewer or parse `images`.
        outsideInput.focus();
        setUserActivation(true);
        await postOpenImage(frame, [{ src: PNG_DATA, title: 'Hijack' }], 0);
        expect(opened).toHaveLength(0);

        let readImages = false;
        await act(async () => {
          const payload = { type: 'openchamber:html-render:open-image', index: 0 };
          Object.defineProperty(payload, 'images', {
            enumerable: true,
            get: () => {
              readImages = true;
              return [{ src: PNG_DATA }];
            },
          });
          const event = new MessageEvent('message', { data: payload });
          Object.defineProperty(event, 'source', { value: frame.contentWindow });
          window.dispatchEvent(event);
        });
        expect(readImages).toBe(false);
        expect(opened).toHaveLength(0);

        // Focused frame without userActivation must be blocked when the API exists.
        frame.focus();
        setUserActivation(false);
        await postOpenImage(frame, [{ src: PNG_DATA, title: 'Timer' }], 0);
        expect(opened).toHaveLength(0);

        // Wrong message source must be ignored even while the frame is focused and active.
        setUserActivation(true);
        await postOpenImage(frame, [{ src: PNG_DATA, title: 'Foreign' }], 0, browser);
        expect(opened).toHaveLength(0);

        // Focused frame + active userActivation opens the viewer and moves focus to the outer wrapper, not the iframe.
        await postOpenImage(frame, [
          { src: PNG_DATA, title: 'Dashboard Capture' },
          { src: JPG_DATA, title: 'photo.jpg' },
        ], 1);
        expect(opened).toHaveLength(1);
        expect(opened[0]?.popup.title).toBe('Report Page');
        expect(opened[0]?.popup.image?.index).toBe(1);
        expect(opened[0]?.popup.image?.gallery).toEqual([
          { url: PNG_DATA, mimeType: 'image/png', filename: 'Dashboard Capture' },
          { url: JPG_DATA, mimeType: 'image/jpeg', filename: 'photo.jpg' },
        ]);
        expect(opened[0]?.trigger).toBeTruthy();
        expect(opened[0]?.trigger).not.toBe(frame);
        expect(opened[0]?.trigger?.contains(frame)).toBe(false);
        expect(document.activeElement).not.toBe(frame);
        expect(document.activeElement?.contains(frame)).toBe(false);

        // A follow-up polling open-image while userActivation is still active is blocked because focus left the iframe.
        await postOpenImage(frame, [{ src: PNG_DATA, title: 'Reopen Spam' }], 0);
        expect(opened).toHaveLength(1);

        // When navigator.userActivation is absent (iOS 15.5-16.3), focusing the frame still permits opening.
        setUserActivation(undefined);
        frame.focus();
        await postOpenImage(frame, [{ src: PNG_DATA, title: 'Legacy WebKit' }], 0);
        expect(opened).toHaveLength(2);
      } finally {
        outsideInput.remove();
      }
    } finally {
      await view.unmount();
    }
  });

  for (const isAnnotating of [true, false] as const) {
    test(`fullscreen image viewing with annotation active: ${isAnnotating}`, () => checkFullscreenImageViewing(isAnnotating));
  }

  async function checkFullscreenImageViewing(isAnnotating: boolean) {
    const view = await mount(<ShownPage part={renderPart('fullscreen-images', '<p>images</p>')} />);
    try {
      const annotate = view.container.querySelector<HTMLButtonElement>('button[aria-label="Annotate page"]');
      const fullscreen = view.container.querySelector<HTMLButtonElement>('button[aria-label="Open full screen"]');
      if (!annotate || !fullscreen) throw new Error('Missing page controls');

      if (isAnnotating) {
        await act(async () => annotate.click());
        expect(annotate.getAttribute('aria-pressed')).toBe('true');
      }
      await act(async () => fullscreen.click());
      const frame = document.querySelector<HTMLIFrameElement>('[data-slot="dialog-content"] iframe');
      if (!frame) throw new Error('Missing fullscreen frame');

      setUserActivation(true);
      frame.focus();
      await postOpenImage(frame, [{ src: AVIF_DATA }]);
      const inertPage = frame.closest('[inert]');
      if (isAnnotating) {
        expect(inertPage).toBeNull();
      } else {
        expect(inertPage).not.toBeNull();
        expect(inertPage?.contains(document.activeElement)).toBe(false);
        expect(document.activeElement).not.toBe(frame);
      }
    } finally {
      setUserActivation(undefined);
      await view.unmount();
    }
  }

  test('sanitizes untrusted rendered-page image titles so savedPictureName and isSvgPicture never trust misleading extensions', async () => {
    const opened: ToolPopupContent[] = [];
    const view = await mount(
      <ShownPage
        part={renderPart('img-names', '<p>names</p>')}
        onShowPopup={(popup) => opened.push(popup)}
      />,
    );

    try {
      const frame = view.container.querySelector('iframe');
      if (!frame) throw new Error('Missing rendered iframe');
      frame.focus();
      setUserActivation(true);

      await postOpenImage(frame, [
        { src: PNG_DATA, title: 'report.html' },
        { src: PNG_DATA, title: 'chart.svg' },
        { src: PNG_DATA, title: 'Release v2.10' },
        { src: PNG_DATA, title: 'dir/sub/Dashboard Capture' },
        { src: JPG_DATA, title: 'photo.JPEG' },
        { src: AVIF_DATA, title: 'hero' },
        { src: AVIF_DATA },
        { src: PNG_DATA },
        // Bypass regressions: 119-char `.html`, >120-char truncation exposing `.html`/`.svg` at index 119, bidi Cf chars, trailing literal ellipsis, URI-like titles.
        { src: PNG_DATA, title: `${'a'.repeat(114)}.html` },
        { src: PNG_DATA, title: `${'a'.repeat(114)}.html ${'x'.repeat(20)}` },
        { src: PNG_DATA, title: `${'a'.repeat(115)}.svg ${'x'.repeat(20)}` },
        { src: PNG_DATA, title: 'report.html\u200E' },
        { src: PNG_DATA, title: 'chart.svg\u200E' },
        { src: PNG_DATA, title: 'invoice\u202Efdp.exe' },
        { src: PNG_DATA, title: 'report.html…' },
        { src: PNG_DATA, title: 'chart.svg …' },
        { src: PNG_DATA, title: 'https://evil.test/steal.png' },
      ], 0);

      expect(opened).toHaveLength(1);
      const gallery = opened[0]?.image?.gallery ?? [];
      expect(gallery.slice(0, 8).map((item) => item.filename)).toEqual([
        'report.html.png',
        'chart.svg.png',
        'Release v2.10.png',
        'dir sub Dashboard Capture',
        'photo.JPEG',
        'hero',
        undefined,
        undefined,
      ]);

      expect(savedPictureName(gallery[0]?.filename, gallery[0]?.mimeType ?? '')).toBe('report.html.png');
      expect(savedPictureName(gallery[1]?.filename, gallery[1]?.mimeType ?? '')).toBe('chart.svg.png');
      expect(isSvgPicture(gallery[1]?.filename ?? '', gallery[1]?.mimeType)).toBe(false);
      expect(savedPictureName(gallery[2]?.filename, gallery[2]?.mimeType ?? '')).toBe('Release v2.10.png');
      expect(savedPictureName(gallery[3]?.filename, gallery[3]?.mimeType ?? '')).toBe('dir sub Dashboard Capture.png');
      expect(savedPictureName(gallery[4]?.filename, gallery[4]?.mimeType ?? '')).toBe('photo.JPEG');
      expect(savedPictureName(gallery[5]?.filename, gallery[5]?.mimeType ?? '')).toBe('hero.avif');
      expect(savedPictureName(gallery[6]?.filename, gallery[6]?.mimeType ?? '')).toBe('image.avif');
      expect(savedPictureName(gallery[7]?.filename, gallery[7]?.mimeType ?? '')).toBe('image.png');

      // Every adversarial PNG title must save with `.png` and never trigger `isSvgPicture`.
      for (const item of gallery.slice(8)) {
        const saved = savedPictureName(item.filename, item.mimeType ?? '');
        expect(saved.endsWith('.png')).toBe(true);
        expect(isSvgPicture(item.filename ?? '', item.mimeType)).toBe(false);
        expect(isSvgPicture(saved, item.mimeType)).toBe(false);
      }
      expect(gallery[16]?.filename).toBeUndefined();
    } finally {
      await view.unmount();
    }
  });
});
