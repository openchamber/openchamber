import React, { act } from 'react';
import { afterAll, expect, jest, test } from 'bun:test';
import { Window } from 'happy-dom';
import { useScrollHoverPause } from './useScrollHoverPause';

const dom = new Window({ url: 'http://scroll-hover-pause.test' });
const originals = new Map<string, PropertyDescriptor | undefined>();
for (const [name, value] of Object.entries({
  window: dom, document: dom.document, getComputedStyle: dom.getComputedStyle.bind(dom), navigator: dom.navigator, HTMLElement: dom.HTMLElement, Element: dom.Element, Node: dom.Node, Event: dom.Event,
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
    const { target, ...rest } = init;
    const event = new Event(type, { bubbles: true });
    for (const [key, value] of Object.entries(rest)) Object.defineProperty(event, key, { value });
    if (type === 'pointerup') window.dispatchEvent(event);
    else ((target as EventTarget | undefined) ?? scroller).dispatchEvent(event);
  };
  return { scroller, fire, unmount: () => act(async () => root.unmount()) };
};

let clock = 1000;
const wheelScroll = (fire: (type: string, init?: Record<string, unknown>) => void, buttons = 0) => {
  clock += 16;
  fire('wheel', { buttons, deltaY: 40, deltaX: 0, timeStamp: clock });
  fire('scroll', { timeStamp: clock + 4 });
};

test('a wheel that scrolls the transcript pauses hover until the scroll rests', async () => {
  const { scroller, fire, unmount } = await mount();
  jest.useFakeTimers();
  try {
    fire('scroll', { timeStamp: (clock += 500) });
    expect(scroller.hasAttribute('data-scroll-paused')).toBe(false);
    wheelScroll(fire);
    expect(scroller.hasAttribute('data-scroll-paused')).toBe(true);
    jest.advanceTimersByTime(100);
    wheelScroll(fire);
    jest.advanceTimersByTime(100);
    expect(scroller.hasAttribute('data-scroll-paused')).toBe(true);
    jest.advanceTimersByTime(100);
    expect(scroller.hasAttribute('data-scroll-paused')).toBe(false);
  } finally {
    jest.useRealTimers();
  }
  await unmount();
});

test('a wheel that scrolls a nested scroller, or a scroll long after the wheel, does not pause', async () => {
  const { scroller, fire, unmount } = await mount();
  const inner = document.createElement('div');
  scroller.append(inner);
  fire('wheel', { buttons: 0, deltaY: 40, deltaX: 0, timeStamp: (clock += 500), target: inner });
  fire('scroll', { timeStamp: clock + 4, target: inner });
  expect(scroller.hasAttribute('data-scroll-paused')).toBe(false);
  fire('scroll', { timeStamp: clock + 400 });
  expect(scroller.hasAttribute('data-scroll-paused')).toBe(false);
  await unmount();
});

test('a wheel inside a nested scroller, even at its end, then a scroll the app makes, does not pause', async () => {
  const { scroller, fire, unmount } = await mount();
  const inner = document.createElement('div');
  inner.style.overflowY = 'auto';
  scroller.append(inner);
  Object.defineProperty(inner, 'scrollHeight', { value: 500 });
  Object.defineProperty(inner, 'clientHeight', { value: 100 });
  fire('wheel', { buttons: 0, deltaY: 40, deltaX: 0, timeStamp: (clock += 500), target: inner });
  fire('scroll', { timeStamp: clock + 4 });
  expect(scroller.hasAttribute('data-scroll-paused')).toBe(false);
  inner.scrollTop = 400;
  fire('wheel', { buttons: 0, deltaY: 40, deltaX: 0, timeStamp: (clock += 500), target: inner });
  fire('scroll', { timeStamp: clock + 4 });
  expect(scroller.hasAttribute('data-scroll-paused')).toBe(false);
  fire('wheel', { buttons: 0, deltaY: 2, deltaX: 40, timeStamp: (clock += 500) });
  fire('scroll', { timeStamp: clock + 4 });
  expect(scroller.hasAttribute('data-scroll-paused')).toBe(false);
  await unmount();
});

test('a move or a press between the wheel and its scroll keeps the pause off', async () => {
  const { scroller, fire, unmount } = await mount();
  fire('wheel', { buttons: 0, deltaY: 40, deltaX: 0, timeStamp: (clock += 500) });
  fire('pointermove', { movementX: 3, movementY: 0 });
  fire('scroll', { timeStamp: clock + 4 });
  expect(scroller.hasAttribute('data-scroll-paused')).toBe(false);
  fire('wheel', { buttons: 0, deltaY: 40, deltaX: 0, timeStamp: (clock += 500) });
  fire('pointerdown');
  fire('scroll', { timeStamp: clock + 4 });
  expect(scroller.hasAttribute('data-scroll-paused')).toBe(false);
  fire('pointerup');
  await unmount();
});

test('moving the pointer or pressing ends a pause, a held button keeps it off, and unmount clears it', async () => {
  const { scroller, fire, unmount } = await mount();
  wheelScroll(fire);
  fire('pointermove', { movementX: 0, movementY: 0 });
  expect(scroller.hasAttribute('data-scroll-paused')).toBe(true);
  fire('pointermove', { movementX: 0, movementY: 2 });
  expect(scroller.hasAttribute('data-scroll-paused')).toBe(false);
  wheelScroll(fire);
  fire('pointerdown');
  expect(scroller.hasAttribute('data-scroll-paused')).toBe(false);
  wheelScroll(fire);
  expect(scroller.hasAttribute('data-scroll-paused')).toBe(false);
  fire('pointerup');
  wheelScroll(fire, 1);
  expect(scroller.hasAttribute('data-scroll-paused')).toBe(false);
  wheelScroll(fire);
  expect(scroller.hasAttribute('data-scroll-paused')).toBe(true);
  await unmount();
  expect(scroller.hasAttribute('data-scroll-paused')).toBe(false);
});
