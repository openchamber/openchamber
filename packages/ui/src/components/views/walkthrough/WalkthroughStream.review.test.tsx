import React, { act } from 'react';
import { expect, test } from 'bun:test';
import { plugin } from 'bun';
import { Window } from 'happy-dom';
import { buildWalkthroughView } from '@/lib/walkthrough/model';
import type { WalkthroughHunk, WalkthroughResult } from '@/lib/walkthrough/types';
import type { ChangeRequestReview } from '@/components/review/useChangeRequestReview';

plugin({
  name: 'walkthrough-worker-url',
  setup(build) {
    build.onLoad({ filter: /\?worker&url$/ }, () => ({ contents: 'export default "";', loader: 'js' }));
  },
});

const hunk = (id: string, path: string, fileKey: string): WalkthroughHunk => ({
  id,
  path,
  fileKey,
  oldPath: null,
  status: 'modified',
  scope: 'pr:1',
  header: '@@ -1,1 +1,1 @@',
  newStart: 1,
  added: 1,
  deleted: 1,
  patch: `diff --git "a/${fileKey}" "b/${fileKey}"\n@@ -1,1 +1,1 @@\n-old\n+new\n`,
});

const result: WalkthroughResult = {
  source: { kind: 'working-tree', scope: 'all' },
  walkthrough: {
    title: 'Walkthrough',
    focus: 'Review focus',
    chapters: [{
      id: 'c1',
      title: 'Chapter 1',
      icon: 'wrench',
      blurb: '',
      stops: [{ id: 's1', title: 'First step', hunkIds: ['h1', 'h2'], importance: 'normal', prose: 'Step one prose.' }],
    }],
  },
  // A name that is not UTF-8 has no readable form; its shown text is no path the forge knows.
  hunks: [hunk('h1', 'café.ts', String.raw`caf\303\251.ts`), hunk('h2', String.raw`"bad\200.ts"`, String.raw`bad\200.ts`), hunk('h3', String.raw`"bad\201.ts"`, String.raw`bad\201.ts`)],
  hunkCount: 3,
};

test('a change request review takes comments on a file only when its name is readable', async () => {
  const dom = new Window({ url: 'http://localhost' });
  const originals = new Map<string, PropertyDescriptor | undefined>();
  const noopObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  const globals = {
    window: dom,
    document: dom.document,
    navigator: dom.navigator,
    location: dom.location,
    localStorage: dom.localStorage,
    Element: dom.Element,
    Document: dom.Document,
    ShadowRoot: dom.ShadowRoot,
    HTMLElement: dom.HTMLElement,
    HTMLButtonElement: dom.HTMLButtonElement,
    HTMLDivElement: dom.HTMLDivElement,
    HTMLInputElement: dom.HTMLInputElement,
    HTMLTextAreaElement: dom.HTMLTextAreaElement,
    SVGElement: dom.SVGElement,
    Node: dom.Node,
    customElements: dom.customElements,
    CSSStyleSheet: dom.CSSStyleSheet,
    Event: dom.Event,
    CustomEvent: dom.CustomEvent,
    KeyboardEvent: dom.KeyboardEvent,
    MouseEvent: dom.MouseEvent,
    MutationObserver: dom.MutationObserver,
    ResizeObserver: noopObserver,
    IntersectionObserver: noopObserver,
    Worker: class {
      postMessage() {}
      terminate() {}
      addEventListener() {}
      removeEventListener() {}
    },
    getComputedStyle: dom.getComputedStyle.bind(dom),
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  for (const [name, value] of Object.entries(globals)) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }

  const previousFetch = globalThis.fetch;
  globalThis.fetch = Object.assign(async () => new Promise<Response>(() => {}), previousFetch);
  const host = document.createElement('div');
  document.body.appendChild(host);
  const { createRoot } = await import('react-dom/client');
  const root = createRoot(host);

  try {
    const { OpenCode } = await import('@opencode/client');
    const { SyncProvider } = await import('@/sync/sync-context');
    const { I18nProvider } = await import('@/lib/i18n');
    const { TooltipProvider } = await import('@/components/ui/tooltip');
    const { ChangeRequestReviewContext } = await import('@/components/review/useChangeRequestReview');
    const { WalkthroughStream } = await import('./WalkthroughStream');
    const sdk = OpenCode.make({ baseUrl: 'http://walkthrough.test', fetch: () => new Promise<Response>(() => undefined) });
    const review: ChangeRequestReview = {
      state: null,
      readFailed: false,
      fileComments: true,
      canWrite: true,
      addComment: async () => true,
      updateComment: async () => true,
      deleteComment: async () => true,
      attachThread: () => {},
      submit: async () => true,
      discard: async () => true,
    };

    await act(async () => {
      root.render(
        <SyncProvider sdk={sdk} directory="/repo">
          <I18nProvider>
            <TooltipProvider>
              <ChangeRequestReviewContext.Provider value={review}>
                <WalkthroughStream
                  view={buildWalkthroughView(result)!}
                  activeStopId="s1"
                  scrollToStopId={null}
                  onActiveStopChange={() => {}}
                  onScrollHandled={() => {}}
                  renderSideBySide={false}
                  wrapLines={false}
                />
              </ChangeRequestReviewContext.Provider>
            </TooltipProvider>
          </I18nProvider>
        </SyncProvider>,
      );
    });

    const fileComments = () => Array.from(host.querySelectorAll<HTMLElement>('[aria-label="Comment on the whole file"]'));
    const addToReview = () => Array.from(host.querySelectorAll('button')).filter((button) => button.textContent?.includes('Add to review'));
    expect(fileComments()).toHaveLength(2);

    await act(async () => fileComments()[0].click());
    expect(addToReview()).toHaveLength(1);
    await act(async () => fileComments()[0].click());
    await act(async () => fileComments()[1].click());
    expect(addToReview()).toHaveLength(0);
    await act(async () => fileComments()[1].click());
    await act(async () => Array.from(host.querySelectorAll('button')).find((button) => button.textContent?.includes('Changes the review left out'))!.click());
    expect(fileComments()).toHaveLength(3);
    await act(async () => fileComments()[2].click());
    expect(addToReview()).toHaveLength(0);
  } finally {
    await act(async () => {
      root.unmount();
    });
    host.remove();
    globalThis.fetch = previousFetch;
    dom.happyDOM.cancelAsync();
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
});
