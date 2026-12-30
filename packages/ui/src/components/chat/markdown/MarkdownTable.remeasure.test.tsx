import { afterAll, beforeEach, expect, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { Window } from 'happy-dom';
import type { Element } from 'hast';
import type { MarkdownPresentation } from './MarkdownPresentationContext';

const browser = new Window({ url: 'http://localhost/' });
let measuredCells = 0;
Object.defineProperty(browser.HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 2000 });
Object.defineProperty(browser.HTMLTableCellElement.prototype, 'getBoundingClientRect', { configurable: true, value() {
  measuredCells += 1;
  return new browser.DOMRect(0, 0, this.textContent.length * 10, 20);
} });
class LayoutObserver {
  callback: () => void;
  stopped = false;
  constructor(callback: () => void) { this.callback = callback; }
  observe() { queueMicrotask(() => { if (!this.stopped) act(() => this.callback()); }); }
  unobserve() {}
  disconnect() { this.stopped = true; }
}
Object.assign(browser, { ResizeObserver: LayoutObserver });
Object.assign(globalThis, {
  window: browser, document: browser.document, Event: browser.Event, CustomEvent: browser.CustomEvent, navigator: browser.navigator,
  KeyboardEvent: browser.KeyboardEvent, MouseEvent: browser.MouseEvent, localStorage: browser.localStorage, sessionStorage: browser.sessionStorage,
  HTMLElement: browser.HTMLElement, Element: browser.Element, Node: browser.Node, SVGElement: browser.SVGElement,
  MutationObserver: browser.MutationObserver, DOMParser: browser.DOMParser, ResizeObserver: LayoutObserver, IS_REACT_ACT_ENVIRONMENT: true,
});

const { MarkdownTable } = await import('./MarkdownTable');
const { MarkdownPresentationContext } = await import('./MarkdownPresentationContext');
const { createMarkdownCodePlugin } = await import('./streamdownCode');
const { getDefaultTheme } = await import('@/lib/theme/themes');
const { useTableRemeasure } = await import('@/hooks/useTableRemeasure');
const { I18nProvider } = await import('@/lib/i18n');

const host = document.createElement('div');
document.body.append(host);
const root = createRoot(host);
afterAll(async () => {
  await act(() => root.unmount());
  browser.happyDOM.abort();
});

const SHORT = 'a widget from its template';
const LONG = 'a widget with the much longer answer of its service';
const presentation: MarkdownPresentation = {
  directory: '', fileReferences: false, fileNavigation: false, settled: true, loopbackPreview: false,
  uiBlocks: false, svgFences: false, settledReply: null, guestLinks: null, chatTableExpansion: false,
  theme: getDefaultTheme(false), mermaidControls: {}, confirmFile: async () => null, code: createMarkdownCodePlugin({ isVSCode: false }),
};

const Drawn = ({ text }: { text: string }) => {
  useTableRemeasure('widget', text);
  return <>{text}</>;
};

let node: Element;
beforeEach(() => { node = { type: 'element', tagName: 'table', properties: {}, children: [] }; });

const show = async (tables: number, text: string) => {
  await act(async () => {
    root.render(<I18nProvider><MarkdownPresentationContext.Provider value={presentation}>
      {Array.from({ length: tables }, (_, index) => (
        <div key={index}><MarkdownTable node={node}><tbody><tr><td><Drawn text={text} /></td></tr></tbody></MarkdownTable></div>
      ))}
    </MarkdownPresentationContext.Provider></I18nProvider>);
  });
  for (let turn = 0; turn < 5; turn += 1) await act(async () => { await Promise.resolve(); });
  return [...host.querySelectorAll('col')].map((column) => column.style.width);
};

test('a table has its measured columns before its first paint', async () => {
  await show(0, SHORT);
  act(() => {
    root.render(<I18nProvider><MarkdownPresentationContext.Provider value={presentation}>
      <MarkdownTable node={node}><tbody><tr><td>{SHORT}</td></tr></tbody></MarkdownTable>
    </MarkdownPresentationContext.Provider></I18nProvider>);
  });
  expect(host.querySelector('col')?.style.width).toBe(`${SHORT.length * 10}px`);
});

test('two copies of one table both widen when the widget they share gets its answer', async () => {
  expect(await show(2, SHORT)).toEqual([`${SHORT.length * 10}px`, `${SHORT.length * 10}px`]);
  expect(await show(2, LONG)).toEqual([`${LONG.length * 10}px`, `${LONG.length * 10}px`]);
});

test('copies that come back after the answer arrived off screen do not keep their old widths', async () => {
  await show(2, SHORT);
  await show(0, SHORT);
  expect(await show(2, LONG)).toEqual([`${LONG.length * 10}px`, `${LONG.length * 10}px`]);
});

test('a table that comes back unchanged keeps its widths without measuring its cells', async () => {
  const before = await show(1, LONG);
  await show(0, LONG);
  measuredCells = 0;
  expect(await show(1, LONG)).toEqual(before);
  expect(measuredCells).toBe(0);
});
