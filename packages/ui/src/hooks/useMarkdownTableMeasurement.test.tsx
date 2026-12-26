import React, { act } from 'react';
import { expect, test } from 'bun:test';
import { Window } from 'happy-dom';

test('a table refits in the frame its chat takes the end width, and otherwise waits for the panel to land', async () => {
  const dom = new Window({ url: 'http://localhost' });
  let resized = () => {};
  class Observer {
    constructor(callback: () => void) { resized = callback; }
    observe() {}
    disconnect() {}
  }
  let frames: Array<() => void> = [];
  const originals = new Map<string, PropertyDescriptor | undefined>();
  const request = (callback: () => void) => frames.push(callback);
  const globals = {
    window: dom, document: dom.document, navigator: dom.navigator, HTMLElement: dom.HTMLElement, Node: dom.Node,
    ResizeObserver: Observer, requestAnimationFrame: request, cancelAnimationFrame: () => {}, IS_REACT_ACT_ENVIRONMENT: true,
  };
  for (const [name, value] of Object.entries(globals)) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  const { createRoot } = await import('react-dom/client');
  const { holdLayoutTransition } = await import('@/lib/layoutAnimation');
  const { useMarkdownTableMeasurement } = await import('./useMarkdownTableMeasurement');
  let width = 600;
  const Table = () => {
    const [fitted, setFitted] = React.useState(0);
    const table = React.useRef<HTMLTableElement>(null);
    const wrapper = React.useRef<HTMLDivElement>(null);
    const read = React.useCallback(() => setFitted(width), []);
    useMarkdownTableMeasurement(table, wrapper, true, false, true, read);
    return <div ref={wrapper}><table ref={table} data-fitted={fitted} /></div>;
  };
  const chat = document.createElement('div');
  document.body.append(chat);
  const root = createRoot(chat);
  const fitted = () => chat.querySelector('table')?.dataset.fitted;
  try {
    await act(async () => root.render(<Table />));
    act(() => resized());
    expect(fitted()).toBe('600');

    const land = holdLayoutTransition();
    width = 650;
    act(() => resized());
    expect(fitted()).toBe('600');

    chat.setAttribute('data-final-width', '');
    width = 700;
    act(() => {
      resized();
      expect(fitted()).toBe('700');
    });

    chat.removeAttribute('data-final-width');
    width = 720;
    act(() => resized());
    expect(fitted()).toBe('700');
    land();
    const due = frames;
    frames = [];
    await act(async () => due.forEach((callback) => callback()));
    expect(fitted()).toBe('720');
  } finally {
    await act(async () => root.unmount());
    await dom.happyDOM.abort();
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
});
