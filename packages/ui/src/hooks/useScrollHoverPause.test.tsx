import React, { act } from 'react';
import { afterAll, expect, jest, test } from 'bun:test';
import { Window } from 'happy-dom';
import { useScrollHoverPause } from './useScrollHoverPause';

const dom = new Window({ url: 'http://scroll-hover-pause.test' });
const originals = new Map<string, PropertyDescriptor | undefined>();
for (const [name, value] of Object.entries({
  window: dom, document: dom.document, navigator: dom.navigator, HTMLElement: dom.HTMLElement, Element: dom.Element, Node: dom.Node, Event: dom.Event, MouseEvent: dom.MouseEvent, PointerEvent: dom.PointerEvent,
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

test('a wheel pauses hover on the content until the scroll rests, and the shield tracks the viewport height', async () => {
  const { scroller, fire, unmount } = await mount();
  jest.useFakeTimers();
  try {
    fire('scroll');
    expect(scroller.hasAttribute('data-scroll-paused')).toBe(false);
    fire('wheel');
    expect(scroller.hasAttribute('data-scroll-paused')).toBe(true);
    expect(scroller.style.getPropertyValue('--oc-scroll-shield-height')).toBe(`${scroller.clientHeight}px`);
    jest.advanceTimersByTime(100);
    fire('wheel');
    jest.advanceTimersByTime(100);
    expect(scroller.hasAttribute('data-scroll-paused')).toBe(true);
    jest.advanceTimersByTime(100);
    expect(scroller.hasAttribute('data-scroll-paused')).toBe(false);
  } finally {
    jest.useRealTimers();
  }
  await unmount();
});

test('moving the pointer or pressing ends a pause, and unmount clears it', async () => {
  const { scroller, fire, unmount } = await mount();
  fire('wheel');
  fire('pointermove', { movementX: 0, movementY: 0 });
  expect(scroller.hasAttribute('data-scroll-paused')).toBe(true);
  fire('pointermove', { movementX: 0, movementY: 2 });
  expect(scroller.hasAttribute('data-scroll-paused')).toBe(false);
  fire('wheel');
  fire('pointerdown');
  expect(scroller.hasAttribute('data-scroll-paused')).toBe(false);
  fire('wheel');
  await unmount();
  expect(scroller.hasAttribute('data-scroll-paused')).toBe(false);
});

test('a click pressed on the shield goes to what lies under the pointer', async () => {
  const { scroller, unmount } = await mount();
  const shield = document.createElement('div');
  shield.className = 'oc-scroll-shield';
  const button = document.createElement('button');
  scroller.append(shield, button);
  let clicks = 0;
  button.addEventListener('click', () => { clicks += 1; });
  const elementFromPoint = document.elementFromPoint;
  document.elementFromPoint = () => button;
  try {
    shield.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    scroller.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(clicks).toBe(1);
    scroller.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(clicks).toBe(1);
  } finally {
    document.elementFromPoint = elementFromPoint;
  }
  await unmount();
});
