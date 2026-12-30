import { afterEach, describe, expect, test } from 'bun:test';
import React, { act } from 'react';
import type { Root } from 'react-dom/client';
import { Window } from 'happy-dom';

const browser = new Window({ url: 'http://localhost/' });
Object.assign(globalThis, {
  window: browser, document: browser.document, navigator: browser.navigator, localStorage: browser.localStorage,
  Node: browser.Node, Element: browser.Element, HTMLElement: browser.HTMLElement, Event: browser.Event,
  customElements: browser.customElements, ResizeObserver: browser.ResizeObserver, IntersectionObserver: browser.IntersectionObserver,
  MutationObserver: browser.MutationObserver, IS_REACT_ACT_ENVIRONMENT: true,
  requestAnimationFrame: browser.requestAnimationFrame.bind(browser), cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
});
// The viewer measures the pane it is laid out in; happy-dom reports no size.
Object.defineProperty(browser.HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 400 });
// React DOM and the i18n store read the DOM when imported, so it goes in first.
const { createRoot } = await import('react-dom/client');
const { I18nProvider } = await import('@/lib/i18n');
const { PdfArtifact } = await import('./PdfArtifact');
type OpenedPdf = import('./pdfjs').OpenedPdf;
type PdfDocument = import('./pdfjs').PdfDocument;

const SRC = 'http://h/api/fs/raw?path=%2Frepo%2Fbook.pdf&oc_url_token=t';

let reactRoot: Root | null = null;
let container: HTMLElement | null = null;

const setPdfViewer = (enabled: boolean | undefined) => {
  Object.defineProperty(browser.navigator, 'pdfViewerEnabled', { configurable: true, get: () => enabled });
};

const fakeDocument = (pages: number, size = { width: 612, height: 792 }): PdfDocument => ({
  numPages: pages,
  getPage: async () => ({
    getViewport: () => size,
    render: () => ({ promise: Promise.resolve(), cancel: () => {} }),
  }),
});

type RenderOptions = {
  src?: string;
  positionKey?: string | null;
  updateAvailable?: boolean;
  onReload?: () => void;
};

const cleanup = async () => {
  await act(async () => reactRoot?.unmount());
  container?.remove();
  reactRoot = null;
  container = null;
};

const render = async (openPdf: (url: string) => Promise<OpenedPdf>, options: RenderOptions = {}) => {
  const { src = SRC, positionKey = null, updateAvailable = false, onReload } = options;
  if (!reactRoot) {
    container = document.createElement('div');
    document.body.appendChild(container);
    reactRoot = createRoot(container);
  }
  await act(async () => reactRoot?.render(
    <I18nProvider>
      <PdfArtifact
        src={src}
        name="book.pdf"
        sizeBytes={2048}
        download={<button type="button">Download</button>}
        openPdf={openPdf}
        positionKey={positionKey}
        updateAvailable={updateAvailable}
        onReload={onReload}
      />
    </I18nProvider>,
  ));
};

afterEach(cleanup);

type Point = { clientX: number; clientY: number };

const finger = (clientX: number, clientY: number): Point[] => [{ clientX, clientY }];
const pair = (distance: number): Point[] => [{ clientX: 100, clientY: 200 }, { clientX: 100 + distance, clientY: 200 }];

const touch = async (target: Element, kind: string, points: ReadonlyArray<Point>, cancelable = true) => {
  let cancelAttempted = false;
  const event = new Event(kind, { bubbles: true, cancelable });
  const cancel = event.preventDefault.bind(event);
  Object.assign(event, {
    touches: points,
    changedTouches: points,
    preventDefault: () => {
      cancelAttempted = true;
      cancel();
    },
  });
  await act(async () => { target.dispatchEvent(event); });
  if (cancelable) expect(event.defaultPrevented).toBe(cancelAttempted);
  return cancelAttempted;
};

const openPages = async () => {
  setPdfViewer(false);
  await render(async () => ({ promise: Promise.resolve(fakeDocument(2)), destroy: async () => {} }));
  const scroller = container?.querySelector<HTMLElement>('.overlay-scrollbar-container');
  if (!scroller) throw new Error('Expected the PDF scroller');
  Object.defineProperties(scroller, {
    clientWidth: { configurable: true, value: 400 },
    clientHeight: { configurable: true, value: 700 },
    scrollWidth: { configurable: true, value: 1000 },
    scrollHeight: { configurable: true, value: 3000 },
  });
  return scroller;
};

const pinchThenLiftOneFinger = async (scroller: HTMLElement) => {
  await touch(scroller, 'touchstart', pair(100));
  await touch(scroller, 'touchmove', pair(160));
  await touch(scroller, 'touchend', finger(100, 200));
};

const offsetOf = (scroller: HTMLElement) => [scroller.scrollLeft, scroller.scrollTop];

const movedFrom = (scroller: HTMLElement, start: number[]) => [scroller.scrollLeft - start[0], scroller.scrollTop - start[1]];

const dragTo = async (scroller: HTMLElement, path: ReadonlyArray<[number, number]>, cancelable = true) => {
  const cancelled: boolean[] = [];
  for (const [x, y] of path) {
    cancelled.push(await touch(scroller, 'touchmove', finger(x, y), cancelable));
  }
  return cancelled;
};

describe('PdfArtifact', () => {
  test('a runtime without a PDF viewer gets the pages from pdf.js, not an empty frame', async () => {
    setPdfViewer(false);
    const opened: string[] = [];
    let destroyed = 0;
    await render(async (url) => {
      opened.push(url);
      return { promise: Promise.resolve(fakeDocument(3)), destroy: async () => { destroyed += 1; } };
    });
    expect(container?.querySelector('iframe')).toBeNull();
    expect(opened).toEqual([SRC]);
    expect(container?.textContent).toContain('3 pages');
    expect(container?.textContent).toContain('2.0 KB');

    await act(async () => reactRoot?.unmount());
    reactRoot = null;
    expect(destroyed).toBe(1);
  });

  for (const [device, userAgent, maxTouchPoints] of [
    ['an iPhone', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148', 5],
    ['an iPad', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)', 5],
    ['a Mac', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)', 0],
  ] as const) {
    test(`${device} ${maxTouchPoints ? 'gets every page, though it reports a viewer that shows only the first' : 'keeps its own viewer'}`, async () => {
      setPdfViewer(true);
      const replaced = Object.entries({ userAgent, maxTouchPoints }).map(([name, value]) => {
        const original = Object.getOwnPropertyDescriptor(browser.navigator, name);
        Object.defineProperty(browser.navigator, name, { configurable: true, get: () => value });
        return { name, original };
      });
      try {
        await render(async () => ({ promise: Promise.resolve(fakeDocument(3)), destroy: async () => {} }));
        expect(container?.querySelectorAll('[data-pdf-page]')).toHaveLength(maxTouchPoints ? 3 : 0);
        expect(container?.querySelectorAll('iframe')).toHaveLength(maxTouchPoints ? 0 : 1);
      } finally {
        for (const { name, original } of replaced) {
          if (original) Object.defineProperty(browser.navigator, name, original);
          else Reflect.deleteProperty(browser.navigator, name);
        }
      }
    });
  }

  test('a PDF pdf.js cannot read says so and offers the download', async () => {
    setPdfViewer(false);
    const invalid = new Error('Invalid PDF structure.');
    invalid.name = 'InvalidPDFException';
    await render(async () => ({ promise: Promise.reject(invalid), destroy: async () => {} }));
    expect(container?.textContent).toContain('This PDF cannot be shown here');
    const buttons = [...(container?.querySelectorAll('button') ?? [])];
    expect(buttons.some((button) => button.textContent === 'Download')).toBe(true);
  });

  test('a read that fails is not blamed on the PDF', async () => {
    setPdfViewer(false);
    const response = new Error('Unexpected server response (401).');
    response.name = 'ResponseException';
    await render(async () => ({ promise: Promise.reject(response), destroy: async () => {} }));
    expect(container?.textContent).toContain('Failed to read file');
    expect(container?.textContent).not.toContain('This PDF cannot be shown here');
  });

  test('the pdf.js viewer offers zoom steps and follows them', async () => {
    setPdfViewer(false);
    await render(async () => ({ promise: Promise.resolve(fakeDocument(3)), destroy: async () => {} }));
    const zoomIn = container?.querySelector<HTMLButtonElement>('button[aria-label="Zoom in"]');
    expect(zoomIn).not.toBeNull();
    // Fit draws the letter page, 816 CSS px at actual size, in the 384px the
    // 400px pane leaves it.
    expect(container?.textContent).toContain('47%');
    await act(async () => zoomIn?.click());
    expect(container?.textContent).toContain('59%');
    const actual = container?.querySelector<HTMLButtonElement>('button[aria-label="Show the page at its actual size"]');
    await act(async () => actual?.click());
    expect(container?.textContent).toContain('100%');
    const fit = container?.querySelector<HTMLButtonElement>('button[aria-label="Fit the page to the panel"]');
    await act(async () => fit?.click());
    expect(container?.textContent).toContain('47%');
  });

  test('a page fit already draws at its own size leaves the percentage chip disabled', async () => {
    setPdfViewer(false);
    await render(async () => ({
      promise: Promise.resolve(fakeDocument(1, { width: 288, height: 432 })),
      destroy: async () => {},
    }));
    const actual = container?.querySelector<HTMLButtonElement>('button[aria-label="Show the page at its actual size"]');
    expect(actual?.disabled).toBe(true);
  });

  test('a runtime with a PDF viewer keeps the frame and never loads pdf.js', async () => {
    setPdfViewer(true);
    let calls = 0;
    await render(async () => {
      calls += 1;
      throw new Error('not expected');
    });
    expect(container?.querySelector('iframe')?.getAttribute('src')).toBe(SRC);
    expect(calls).toBe(0);
  });

  test('a runtime that does not say whether it has a PDF viewer keeps the frame', async () => {
    setPdfViewer(undefined);
    await render(async () => {
      throw new Error('not expected');
    });
    expect(container?.querySelector('iframe')?.getAttribute('src')).toBe(SRC);
  });

  test('a built-in PDF viewer keeps the frame on screen until the reader asks for the changed file', async () => {
    setPdfViewer(true);
    let reloads = 0;
    const openPdf = async () => {
      throw new Error('not expected');
    };
    await render(openPdf);
    const frame = container?.querySelector('iframe');
    expect(frame?.getAttribute('src')).toBe(SRC);
    await render(openPdf, { updateAvailable: true, onReload: () => { reloads += 1; } });
    expect(container?.querySelector('iframe')).toBe(frame);
    expect(frame?.getAttribute('src')).toBe(SRC);
    expect(container?.querySelector('[role="status"]')?.textContent).toContain('Reload opens the new version at page 1.');
    const reload = [...(container?.querySelectorAll('button') ?? [])].find((button) => button.textContent === 'Reload');
    expect(reload).toBeDefined();
    await act(async () => reload?.click());
    expect(reloads).toBe(1);
  });

  test('a pdf.js PDF reopened after a revision update returns to its scroll position and zoom', async () => {
    setPdfViewer(false);
    const opened: string[] = [];
    const openPdf = async (url: string): Promise<OpenedPdf> => {
      opened.push(url);
      return { promise: Promise.resolve(fakeDocument(3)), destroy: async () => {} };
    };
    const positionKey = JSON.stringify(['runtime-test', '/repo', '/repo/book.pdf']);
    await render(openPdf, { positionKey });
    const scroller = container?.querySelector<HTMLElement>('.overlay-scrollbar-container');
    expect(scroller).not.toBeNull();
    const zoomIn = container?.querySelector<HTMLButtonElement>('button[aria-label="Zoom in"]');
    await act(async () => zoomIn?.click());
    expect(container?.textContent).toContain('59%');
    await act(async () => {
      if (!scroller) return;
      scroller.scrollTop = 280;
      scroller.scrollLeft = 12;
      scroller.dispatchEvent(new Event('scroll'));
    });

    await cleanup();
    const updatedSrc = `${SRC}&revision=1`;
    await render(openPdf, { positionKey, src: updatedSrc });
    expect(opened).toEqual([SRC, updatedSrc]);
    const reopenedScroller = container?.querySelector<HTMLElement>('.overlay-scrollbar-container');
    expect(reopenedScroller?.scrollTop).toBe(280);
    expect(reopenedScroller?.scrollLeft).toBe(12);
    expect(container?.textContent).toContain('59%');

    for (const identity of [
      ['other-server', '/repo', '/repo/book.pdf'],
      ['runtime-test', '/other-project', '/repo/book.pdf'],
      ['runtime-test', '/repo', '/repo/other.pdf'],
    ]) {
      await cleanup();
      await render(openPdf, { positionKey: JSON.stringify(identity), src: updatedSrc });
      expect(container?.querySelector('.overlay-scrollbar-container')?.scrollTop).toBe(0);
      expect(container?.textContent).toContain('47%');
    }
  });

  for (const [ending, type, touches] of [
    ['one finger lifts', 'touchend', [{ clientX: 100, clientY: 200 }]],
    ['the system cancels the touches', 'touchcancel', []],
    ['a finger that started outside the page list lifts and the other moves', 'touchmove', [{ clientX: 100, clientY: 200 }]],
    ['a third finger lands', 'touchstart', [{ clientX: 100, clientY: 200 }, { clientX: 300, clientY: 200 }, { clientX: 200, clientY: 400 }]],
  ] as const) {
    test(`a pinch draws the pages once at the width it settles on, when ${ending}`, async () => {
      setPdfViewer(false);
      const realObserver = globalThis.IntersectionObserver;
      class VisibleObserver {
        constructor(private readonly callback: (entries: Array<{ isIntersecting: boolean }>) => void) {}
        observe() { queueMicrotask(() => this.callback([{ isIntersecting: true }])); }
        disconnect() {}
        unobserve() {}
      }
      Object.assign(globalThis, { IntersectionObserver: VisibleObserver });
      try {
        const drawn: number[] = [];
        const doc: PdfDocument = {
          numPages: 2,
          getPage: async () => ({
            getViewport: ({ scale }) => ({ width: 612 * scale, height: 792 * scale }),
            render: ({ viewport }) => {
              drawn.push(Math.round(viewport.width));
              return { promise: Promise.resolve(), cancel: () => {} };
            },
          }),
        };
        await render(async () => ({ promise: Promise.resolve(doc), destroy: async () => {} }));
        expect(drawn).toEqual([384, 384]);

        const scroller = container?.querySelector<HTMLElement>('.overlay-scrollbar-container');
        const pageWidth = () => Number.parseFloat(container?.querySelector<HTMLElement>('[data-pdf-page="0"]')?.style.width ?? '0');
        const send = (kind: string, points: ReadonlyArray<{ clientX: number; clientY: number }>) => act(async () => {
          scroller?.dispatchEvent(Object.assign(new Event(kind, { bubbles: true, cancelable: true }), { touches: points, changedTouches: points }));
        });
        const fingers = (distance: number) => [{ clientX: 100, clientY: 200 }, { clientX: 100 + distance, clientY: 200 }];

        await send('touchstart', fingers(100));
        for (const distance of [120, 140, 160, 200]) await send('touchmove', fingers(distance));
        expect(pageWidth()).toBe(768);
        expect(drawn).toEqual([384, 384]);

        await send(type, touches);
        expect(drawn).toEqual([384, 384, 768, 768]);
      } finally {
        Object.assign(globalThis, { IntersectionObserver: realObserver });
      }
    });
  }

  test('a finger the browser leaves dead after a pinch scrolls the pages by its travel', async () => {
    const scroller = await openPages();
    await pinchThenLiftOneFinger(scroller);
    const start = offsetOf(scroller);

    expect(await dragTo(scroller, [[95, 190]])).toEqual([false]);
    expect(movedFrom(scroller, start)).toEqual([0, 0]);

    expect(await dragTo(scroller, [[70, 170]])).toEqual([true]);
    expect(movedFrom(scroller, start)).toEqual([30, 30]);

    expect(await dragTo(scroller, [[70, 150]], false)).toEqual([false]);
    expect(movedFrom(scroller, start)).toEqual([30, 50]);
  });

  test('a finger the browser leaves dead after a pinch scrolls the pages when it only travels sideways', async () => {
    const scroller = await openPages();
    await pinchThenLiftOneFinger(scroller);
    const start = offsetOf(scroller);

    expect(await dragTo(scroller, [[90, 200], [60, 200]])).toEqual([false, true]);
    expect(movedFrom(scroller, start)).toEqual([40, 0]);
  });

  test('a finger the browser scrolls after a pinch stays with the browser', async () => {
    const scroller = await openPages();
    await pinchThenLiftOneFinger(scroller);

    expect(await dragTo(scroller, [[100, 160]])).toEqual([false]);
    scroller.scrollTop += 40;
    const start = offsetOf(scroller);

    expect(await dragTo(scroller, [[100, 120], [100, 80]])).toEqual([false, false]);
    expect(movedFrom(scroller, start)).toEqual([0, 0]);
  });

  test('a wobble under the touch slop after a pinch stays with the browser', async () => {
    const scroller = await openPages();
    await pinchThenLiftOneFinger(scroller);
    const start = offsetOf(scroller);

    expect(await dragTo(scroller, [[103, 198], [98, 202], [102, 205], [99, 196]])).toEqual([false, false, false, false]);
    expect(movedFrom(scroller, start)).toEqual([0, 0]);
  });

  test('a pinch whose other finger started on the toolbar hands the finger on the pages to them', async () => {
    const scroller = await openPages();
    await touch(scroller, 'touchstart', pair(100));
    await touch(scroller, 'touchmove', pair(160));
    expect(await dragTo(scroller, [[260, 200]])).toEqual([false]);
    const start = offsetOf(scroller);

    expect(await dragTo(scroller, [[260, 190], [260, 170]])).toEqual([false, true]);
    expect(movedFrom(scroller, start)).toEqual([0, 30]);
  });

  test('a drag with no pinch before it stays with the browser', async () => {
    const scroller = await openPages();
    await touch(scroller, 'touchstart', finger(100, 200));

    expect(await dragTo(scroller, [[100, 180], [100, 150]])).toEqual([false, false]);
    expect(offsetOf(scroller)).toEqual([0, 0]);
  });

  test('a new touch ends the hand-off', async () => {
    const scroller = await openPages();
    await pinchThenLiftOneFinger(scroller);
    await dragTo(scroller, [[100, 190], [100, 160]]);
    await touch(scroller, 'touchend', []);
    await touch(scroller, 'touchstart', finger(300, 400));
    const start = offsetOf(scroller);

    expect(await dragTo(scroller, [[300, 380], [300, 350]])).toEqual([false, false]);
    expect(movedFrom(scroller, start)).toEqual([0, 0]);
  });

  test('a third finger ends the pinch, so the finger left after it is not handed off', async () => {
    const scroller = await openPages();
    await touch(scroller, 'touchstart', pair(100));
    await touch(scroller, 'touchstart', [...pair(100), ...finger(300, 200)]);
    await touch(scroller, 'touchend', [...finger(200, 200), ...finger(300, 200)]);
    await touch(scroller, 'touchend', finger(300, 200));
    const start = offsetOf(scroller);

    expect(await dragTo(scroller, [[300, 190], [300, 170]])).toEqual([false, false]);
    expect(movedFrom(scroller, start)).toEqual([0, 0]);
  });

  test('a pinch that ends with both fingers lifting together raises no error', async () => {
    const scroller = await openPages();
    const errors: string[] = [];
    const record = (event: InstanceType<typeof browser.Event>) => { errors.push(event instanceof browser.ErrorEvent ? event.message : event.type); };
    browser.addEventListener('error', record);
    try {
      await touch(scroller, 'touchstart', pair(100));
      await touch(scroller, 'touchmove', pair(160));
      await touch(scroller, 'touchend', []);
    } finally {
      browser.removeEventListener('error', record);
    }

    expect(errors).toEqual([]);
  });

  test('a second finger on the pages ends the hand-off', async () => {
    const scroller = await openPages();
    await pinchThenLiftOneFinger(scroller);
    await dragTo(scroller, [[100, 190], [100, 160]]);
    const start = offsetOf(scroller);

    await touch(scroller, 'touchmove', [{ clientX: 100, clientY: 140 }, { clientX: 300, clientY: 20 }]);
    expect(await dragTo(scroller, [[100, 120]])).toEqual([false]);
    expect(movedFrom(scroller, start)).toEqual([0, 0]);
  });

  for (const [direction, axis] of [['up or down', 'scrollTop'], ['sideways', 'scrollLeft']] as const) {
    test(`the hand-off ends when something else scrolls the pages ${direction}`, async () => {
      const scroller = await openPages();
      await pinchThenLiftOneFinger(scroller);
      await dragTo(scroller, [[100, 190], [100, 160]]);
      scroller[axis] += 25;
      const start = offsetOf(scroller);

      expect(await dragTo(scroller, [[100, 120]])).toEqual([false]);
      expect(movedFrom(scroller, start)).toEqual([0, 0]);
    });
  }

  test('a second pinch gives the browser the same first moves as the first one', async () => {
    const scroller = await openPages();
    await pinchThenLiftOneFinger(scroller);
    await dragTo(scroller, [[100, 190], [100, 160]]);
    await touch(scroller, 'touchend', []);
    await pinchThenLiftOneFinger(scroller);
    const start = offsetOf(scroller);

    expect(await dragTo(scroller, [[103, 198], [98, 202], [102, 205], [99, 196]])).toEqual([false, false, false, false]);
    expect(movedFrom(scroller, start)).toEqual([0, 0]);
  });

  test('a pinch goes on when a finger lifts and two others stay down', async () => {
    const scroller = await openPages();
    const pageWidth = () => Number.parseFloat(container?.querySelector<HTMLElement>('[data-pdf-page="0"]')?.style.width ?? '0');
    const before = pageWidth();
    await touch(scroller, 'touchstart', pair(100));
    await touch(scroller, 'touchend', pair(100));
    await touch(scroller, 'touchmove', pair(200));

    expect(pageWidth()).toBeGreaterThan(before);
  });

  test('a shorter replacement clamps scroll once, then Zoom In keeps the viewport anchor', async () => {
    setPdfViewer(false);
    const realResizeObserver = globalThis.ResizeObserver;
    const resizeCallbacks = new Set<() => void>();
    const maxTop = (scroller: Element) => {
      const pages = [...scroller.querySelectorAll<HTMLElement>('[data-pdf-page]')];
      const height = pages.reduce((total, page) => total + Number.parseFloat(page.style.height) + 8, 8);
      return Math.max(0, height - scroller.clientHeight);
    };
    const measured = new WeakSet<Element>();
    // happy-dom does not lay out pages. Clamp writes against the rendered
    // page boxes and deliver resize notifications after React commits.
    class PdfLayoutObserver {
      private readonly notify: () => void;
      constructor(callback: ResizeObserverCallback) {
        this.notify = () => callback([], this);
      }
      observe(target: Element) {
        resizeCallbacks.add(this.notify);
        if (!target.classList.contains('overlay-scrollbar-container') || measured.has(target)) return;
        measured.add(target);
        let top = 0;
        Object.defineProperties(target, {
          clientHeight: { get: () => 200 },
          scrollTop: {
            get: () => top,
            set: (next: number) => { top = Math.max(0, Math.min(next, maxTop(target))); },
          },
        });
      }
      unobserve() {}
      disconnect() { resizeCallbacks.delete(this.notify); }
    }
    globalThis.ResizeObserver = PdfLayoutObserver;
    try {
      const positionKey = JSON.stringify(['runtime-test', '/repo', '/repo/shorter.pdf']);
      const openPdf = async (url: string): Promise<OpenedPdf> => ({
        promise: Promise.resolve(fakeDocument(url === SRC ? 4 : 1)),
        destroy: async () => {},
      });
      await render(openPdf, { positionKey });
      const longScroller = container?.querySelector('.overlay-scrollbar-container');
      if (!longScroller) throw new Error('Expected the original PDF scroller');
      await act(async () => {
        longScroller.scrollTop = 1_000;
        longScroller.dispatchEvent(new Event('scroll'));
      });
      expect(longScroller.scrollTop).toBe(1_000);

      await render(openPdf, { positionKey, src: `${SRC}&shorter=1` });
      const scroller = container?.querySelector('.overlay-scrollbar-container');
      const page = scroller?.querySelector<HTMLElement>('[data-pdf-page="0"]');
      if (!scroller || !page) throw new Error('Expected the replacement PDF page');
      await act(async () => { [...resizeCallbacks].forEach((notify) => notify()); });
      expect(scroller.scrollTop).toBe(maxTop(scroller));
      expect(scroller.scrollTop).toBe(313);

      page.getBoundingClientRect = () => new browser.DOMRect(8, 8 - scroller.scrollTop, 384, Number.parseFloat(page.style.height));
      await act(async () => container?.querySelector<HTMLButtonElement>('button[aria-label="Zoom in"]')?.click());
      await act(async () => { [...resizeCallbacks].forEach((notify) => notify()); });
      expect(container?.textContent).toContain('59%');
      expect(scroller.scrollTop).toBeCloseTo(414.25);
      expect(scroller.scrollTop).toBeLessThan(maxTop(scroller));
    } finally {
      globalThis.ResizeObserver = realResizeObserver;
    }
  });
});
