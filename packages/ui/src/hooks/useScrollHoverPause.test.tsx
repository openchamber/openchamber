import React, { act } from 'react';
import { afterAll, expect, jest, test } from 'bun:test';
import { Window } from 'happy-dom';
import { useScrollHoverPause } from './useScrollHoverPause';

const dom = new Window({ url: 'http://scroll-hover-pause.test' });
const originals = new Map<string, PropertyDescriptor | undefined>();
for (const [name, value] of Object.entries({
  window: dom, document: dom.document, navigator: dom.navigator, HTMLElement: dom.HTMLElement, Element: dom.Element, Node: dom.Node, Event: dom.Event,
  IS_REACT_ACT_ENVIRONMENT: true,
})) {
  originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
}
afterAll(() => {
  for (const [name, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
  dom.happyDOM.close();
});


const mount = async () => {
  const { createRoot } = await import('react-dom/client');
  const scroller = document.createElement('div');
  const container = document.createElement('div');
  document.body.append(scroller, container);
  const root = createRoot(container);
  function Probe() {
    useScrollHoverPause(scroller);
    return null;
  }
  await act(async () => root.render(<Probe />));
  const fire = (type: string, init: Record<string, unknown> = {}) => {
    const event = new Event(type, { bubbles: true });
    Object.assign(event, init);
    if (type === 'pointerup') window.dispatchEvent(event);
    else scroller.dispatchEvent(event);
  };
  return { scroller, fire, unmount: () => act(async () => root.unmount()) };
};

test('a wheel pauses hover on the content until the scroll rests; a scroll the app makes does not', async () => {
  const { scroller, fire, unmount } = await mount();
  jest.useFakeTimers();
  try {
    fire('scroll');
    expect(scroller.hasAttribute('data-scroll-paused')).toBe(false);
    fire('wheel', { buttons: 0 });
    expect(scroller.hasAttribute('data-scroll-paused')).toBe(true);
    jest.advanceTimersByTime(100);
    fire('wheel', { buttons: 0 });
    jest.advanceTimersByTime(100);
    expect(scroller.hasAttribute('data-scroll-paused')).toBe(true);
    jest.advanceTimersByTime(100);
    expect(scroller.hasAttribute('data-scroll-paused')).toBe(false);
  } finally {
    jest.useRealTimers();
  }
  await unmount();
});

test('moving the pointer or pressing ends a pause, a held button keeps it off, and unmount clears it', async () => {
  const { scroller, fire, unmount } = await mount();
  fire('wheel', { buttons: 0 });
  fire('pointermove', { movementX: 0, movementY: 0 });
  expect(scroller.hasAttribute('data-scroll-paused')).toBe(true);
  fire('pointermove', { movementX: 0, movementY: 2 });
  expect(scroller.hasAttribute('data-scroll-paused')).toBe(false);
  fire('wheel', { buttons: 0 });
  fire('pointerdown');
  expect(scroller.hasAttribute('data-scroll-paused')).toBe(false);
  fire('wheel', { buttons: 0 });
  expect(scroller.hasAttribute('data-scroll-paused')).toBe(false);
  fire('pointerup');
  fire('wheel', { buttons: 1 });
  expect(scroller.hasAttribute('data-scroll-paused')).toBe(false);
  fire('wheel', { buttons: 0 });
  expect(scroller.hasAttribute('data-scroll-paused')).toBe(true);
  await unmount();
  expect(scroller.hasAttribute('data-scroll-paused')).toBe(false);
});
