import { afterEach, beforeEach, expect, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Window } from 'happy-dom';

import type { FileNode } from './fileNode';

// happy-dom has no layout. The scroller below lays the tree out the way the
// browser does: rows of ROW px stacked from the list's top, a VIEWPORT px
// window onto them at scrollTop, scrollTo clamped to the content and reported
// with a later scroll event. Everything else is the real hook and virtualizer.
const ROW = 28;
const VIEWPORT = 280;
const COUNT = 200;
const ROOT = '/repo';
const files: FileNode[] = Array.from({ length: COUNT }, (_, index) => ({
  name: `f${String(index).padStart(3, '0')}.ts`,
  path: `${ROOT}/f${String(index).padStart(3, '0')}.ts`,
  type: 'file',
}));
const childrenByDir = { [ROOT]: files };
const noExpanded = new Set<string>();
const noErrors = {};
const pathAt = (index: number) => files[index]!.path;
const maxScroll = COUNT * ROW - VIEWPORT;
const centred = (index: number) => Math.min(maxScroll, Math.max(0, index * ROW + ROW / 2 - VIEWPORT / 2));

let browser: Window;
let root: Root;
let scroller: HTMLElement | null = null;
const descriptors = new Map<string, PropertyDescriptor | undefined>();

// Frames, and the scroll events a write reports, run only when the test
// steps them, so a reveal settles in frames rather than in guessed time.
let frames = new Map<number, () => void>();
let nextFrame = 1;
const queueFrame = (run: () => void) => {
  const id = nextFrame++;
  frames.set(id, run);
  return id;
};

const translateY = (element: HTMLElement) => Number(/translateY\((-?[\d.]+)px\)/.exec(element.style.transform)?.[1] ?? 0);

beforeEach(() => {
  browser = new Window({ url: 'http://localhost' });
  frames = new Map();
  const requestFrame = (callback: FrameRequestCallback) => queueFrame(() => callback(0));
  const cancelFrame = (id: number) => { frames.delete(id); };
  // The virtualizer takes its frames from the scroller's window.
  Object.defineProperty(browser, 'requestAnimationFrame', { configurable: true, value: requestFrame });
  Object.defineProperty(browser, 'cancelAnimationFrame', { configurable: true, value: cancelFrame });
  for (const [key, value] of Object.entries({
    window: browser,
    document: browser.document,
    navigator: browser.navigator,
    Element: browser.Element,
    HTMLElement: browser.HTMLElement,
    Event: browser.Event,
    requestAnimationFrame: requestFrame,
    cancelAnimationFrame: cancelFrame,
    IS_REACT_ACT_ENVIRONMENT: true,
  })) {
    descriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  }
  const proto = browser.HTMLElement.prototype;
  Object.defineProperty(proto, 'offsetParent', { configurable: true, get: () => browser.document.body });
  Object.defineProperty(proto, 'offsetHeight', { configurable: true, get: () => ROW });
  Object.defineProperty(proto, 'clientWidth', { configurable: true, get: () => 200 });
  Object.defineProperty(proto, 'clientHeight', {
    configurable: true,
    get(this: HTMLElement) { return this === scroller ? VIEWPORT : ROW; },
  });
  Object.defineProperty(proto, 'getBoundingClientRect', {
    configurable: true,
    value(this: HTMLElement) {
      const scrollTop = scroller?.scrollTop ?? 0;
      const box = (top: number, height: number) => ({ top, bottom: top + height, height, left: 0, right: 200, width: 200, x: 0, y: top });
      if (this === scroller) return box(0, VIEWPORT);
      if (this.tagName === 'UL') return box(-scrollTop, COUNT * ROW);
      if (this.tagName === 'LI') return box(translateY(this) - scrollTop, ROW);
      return box(0, 0);
    },
  });
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  scroller = null;
  await browser.happyDOM.close();
  for (const [key, descriptor] of descriptors) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
  descriptors.clear();
});

const settle = async () => {
  for (let step = 0; step < 50 && frames.size > 0; step += 1) {
    const due = [...frames.values()];
    frames = new Map();
    await act(async () => { for (const run of due) run(); });
  }
  if (frames.size > 0) throw new Error('the tree kept scheduling frames');
};

const installScroller = (element: HTMLElement) => {
  let top = 0;
  Object.defineProperty(element, 'scrollTop', { configurable: true, get: () => top, set: (value: number) => { top = value; } });
  Object.defineProperty(element, 'scrollHeight', { configurable: true, get: () => COUNT * ROW });
  Object.defineProperty(element, 'scrollTo', {
    configurable: true,
    value: (options: ScrollToOptions) => {
      top = Math.max(0, Math.min(maxScroll, options.top ?? top));
      // Browsers report a scroll after the write, not inside it.
      queueFrame(() => element.dispatchEvent(new Event('scroll')));
    },
  });
};

const renderTree = async () => {
  const { useVirtualFileTree } = await import('./useVirtualFileTree');
  const Tree = ({ selectedPath }: { selectedPath: string | null }) => {
    const treeListRef = React.useRef<HTMLUListElement | null>(null);
    const tree = useVirtualFileTree({
      root: ROOT, childrenByDir, expandedPathSet: noExpanded, loadErrorsByDir: noErrors,
      selectedPath, moveDragPath: null, slidingRowPaths: null, treeListRef,
    });
    const { setTreeScrollElement } = tree;
    const attachScroller = React.useCallback((element: HTMLDivElement | null) => {
      if (element && element !== scroller) installScroller(element);
      scroller = element;
      setTreeScrollElement(element);
    }, [setTreeScrollElement]);
    return (
      <div ref={attachScroller}>
        <ul ref={tree.attachTreeList} style={{ height: tree.totalSize }}>
          {tree.virtualRows.map((item) => {
            const row = tree.treeRows[item.index];
            const path = row?.kind === 'node' ? row.node.path : undefined;
            return (
              <li key={item.key} ref={tree.measureRow} data-index={item.index} data-tree-row-path={path}
                style={{ transform: `translateY(${item.start - tree.treeListOffset}px)` }}>{path}</li>
            );
          })}
        </ul>
      </div>
    );
  };
  const select = async (path: string | null) => {
    await act(async () => root.render(<Tree selectedPath={path} />));
    await settle();
  };
  const scrollTo = async (top: number) => {
    await act(async () => scroller!.scrollTo({ top }));
    await settle();
  };
  const mounted = (index: number) => browser.document.querySelector(`[data-tree-row-path="${pathAt(index)}"]`) !== null;
  await select(null);
  return { select, scrollTo, mounted, scrollTop: () => scroller!.scrollTop };
};

test('a revealed row the list has not drawn lands centred', async () => {
  const tree = await renderTree();
  expect(tree.mounted(150)).toBe(false);
  await tree.select(pathAt(150));
  expect(tree.scrollTop()).toBe(centred(150));
});

test('a drawn row wholly below or above the viewport lands centred', async () => {
  const tree = await renderTree();
  expect(tree.mounted(15)).toBe(true);
  await tree.select(pathAt(15));
  expect(tree.scrollTop()).toBe(centred(15));

  await tree.scrollTo(50 * ROW);
  expect(tree.mounted(40)).toBe(true);
  await tree.select(pathAt(40));
  expect(tree.scrollTop()).toBe(centred(40));
});

test('centring stays inside the scroll bounds at both ends of the list', async () => {
  const tree = await renderTree();
  await tree.select(pathAt(COUNT - 1));
  expect(tree.scrollTop()).toBe(maxScroll);
  await tree.select(pathAt(0));
  expect(tree.scrollTop()).toBe(0);
});

test('a partly clipped row moves only enough to come into view', async () => {
  const tree = await renderTree();
  await tree.scrollTo(50 * ROW + 10);
  // Row 60 spans 1680-1708 under a viewport of 1410-1690: its bottom 18px are cut off.
  await tree.select(pathAt(60));
  expect(tree.scrollTop()).toBe(61 * ROW - VIEWPORT);

  await tree.scrollTo(50 * ROW + 10);
  // Row 50 spans 1400-1428 under the same viewport: its top 10px are cut off.
  await tree.select(pathAt(50));
  expect(tree.scrollTop()).toBe(50 * ROW);
});

test('switching between rows already on screen keeps the scroll position', async () => {
  const tree = await renderTree();
  await tree.scrollTo(50 * ROW);
  for (const index of [52, 58, 50, 59]) {
    await tree.select(pathAt(index));
    expect(tree.scrollTop()).toBe(50 * ROW);
  }
});
