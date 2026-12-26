import { afterAll, beforeAll, expect, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { Window } from 'happy-dom';
import { useHeldHeightRef } from './useHeldHeightRef';

const dom = new Window({ url: 'http://held-height.test' });
const originals = new Map<string, PropertyDescriptor | undefined>();
let rows = 0;

/** Reports an element's first size after the commit that attached it, as a browser does. */
class FirstSizeObserver {
  constructor(private readonly report: () => void) {}
  observe() { queueMicrotask(this.report); }
  disconnect() {}
}

beforeAll(() => {
  for (const [name, value] of Object.entries({
    window: dom, document: dom.document, navigator: dom.navigator,
    HTMLElement: dom.HTMLElement, Element: dom.Element, Node: dom.Node, ResizeObserver: FirstSizeObserver, IS_REACT_ACT_ENVIRONMENT: true,
  })) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  Object.defineProperty(dom.HTMLElement.prototype, 'offsetHeight', {
    configurable: true,
    get(this: HTMLElement) {
      return Number.parseFloat(this.style.height) || rows * 26;
    },
  });
});

afterAll(() => {
  for (const [name, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
});

let expire = () => {};
const fakeTimer = (_ms: number, release: () => void) => {
  expire = release;
  return () => { expire = () => {}; };
};

const Card: React.FC<{ hold: boolean }> = ({ hold }) => {
  const ref = useHeldHeightRef(hold, fakeTimer);
  return <section ref={ref} />;
};

test('a card keeps the height it had, neither shrinking nor growing, while the next session is still loading', async () => {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const card = () => {
    const element = container.querySelector('section');
    if (!element) throw new Error('card not rendered');
    return element;
  };

  rows = 5;
  await act(async () => root.render(<Card hold={false} />));
  expect(card().style.height).toBe('');

  rows = 1;
  await act(async () => root.render(<Card hold />));
  expect(card().style.height).toBe('130px');

  rows = 2;
  await act(async () => root.render(<Card hold={false} />));
  expect(card().style.height).toBe('');

  rows = 0;
  await act(async () => root.render(<Card hold />));
  expect(card().style.height).toBe('52px');
  rows = 6;
  await act(async () => root.render(<Card hold />));
  expect(card().style.height).toBe('52px');
  await act(async () => expire());
  expect(card().style.height).toBe('');

  await act(async () => root.unmount());
  container.remove();
});
