import React, { act } from 'react';
import { expect, jest, test } from 'bun:test';
import { Window } from 'happy-dom';

test('a value counts as held after its delay, and a short flip never does', async () => {
  const dom = new Window({ url: 'http://localhost' });
  const originals = new Map<string, PropertyDescriptor | undefined>();
  const globals = {
    window: dom, document: dom.document, navigator: dom.navigator, HTMLElement: dom.HTMLElement, Node: dom.Node, IS_REACT_ACT_ENVIRONMENT: true,
  };
  for (const [name, value] of Object.entries(globals)) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  const { createRoot } = await import('react-dom/client');
  const { useTrueFor } = await import('./useTrueFor');
  const seen: boolean[] = [];
  const Probe = ({ value }: { value: boolean }) => {
    seen.push(useTrueFor(value, 40));
    return null;
  };
  const root = createRoot(document.createElement('div'));
  const show = async (value: boolean, waitMs = 0) => {
    await act(async () => root.render(<Probe value={value} />));
    await act(async () => { jest.advanceTimersByTime(waitMs); });
  };
  jest.useFakeTimers();
  try {
    await show(true);
    expect(seen).toEqual([true]);
    await show(false);
    expect(seen.at(-1)).toBe(false);

    seen.length = 0;
    await show(true);
    await show(false, 80);
    expect(seen).not.toContain(true);

    await show(true, 80);
    expect(seen.at(-1)).toBe(true);
  } finally {
    jest.useRealTimers();
    await act(async () => root.unmount());
    await dom.happyDOM.abort();
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
});
