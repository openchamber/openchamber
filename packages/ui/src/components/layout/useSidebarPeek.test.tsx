import { afterEach, beforeEach, expect, jest, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Window } from 'happy-dom';

import type { SidebarPeekState } from './useSidebarPeek';

let browser: Window;
let root: Root;
const descriptors = new Map<string, PropertyDescriptor | undefined>();
let seen: SidebarPeekState = false;

beforeEach(() => {
  browser = new Window({ url: 'http://localhost', width: 1200, height: 800 });
  for (const [key, value] of Object.entries({
    window: browser,
    document: browser.document,
    navigator: browser.navigator,
    Element: browser.Element,
    HTMLElement: browser.HTMLElement,
    Event: browser.Event,
    PointerEvent: browser.PointerEvent,
    MouseEvent: browser.MouseEvent,
    getComputedStyle: browser.getComputedStyle.bind(browser),
    IS_REACT_ACT_ENVIRONMENT: true,
  })) {
    descriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  }
  const host = document.createElement('div');
  host.id = 'root';
  document.body.append(host);
  root = createRoot(host);
  seen = false;
  jest.useFakeTimers();
});

afterEach(async () => {
  await act(async () => root.unmount());
  jest.useRealTimers();
  await browser.happyDOM.close();
  for (const [key, descriptor] of descriptors) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
  descriptors.clear();
});

const passDwell = () => act(() => { jest.advanceTimersByTime(80); });

const renderPeek = async (enabled: boolean) => {
  const { useSidebarPeek } = await import('./useSidebarPeek');
  const Probe = ({ on }: { on: boolean }) => {
    seen = useSidebarPeek({ enabled: on, layoutAnimationMs: 0 }).state;
    return null;
  };
  await act(async () => root.render(<Probe on={enabled} />));
};

const restMouseOnStartEdge = async () => {
  await act(async () => {
    document.dispatchEvent(new PointerEvent('pointermove', { pointerType: 'mouse', buttons: 0, clientX: 4, clientY: 300 }));
  });
};

test('a mouse resting on the start edge reveals the collapsed sidebar while edge peek is on', async () => {
  await renderPeek(true);
  await restMouseOnStartEdge();
  passDwell();
  expect(seen).toBe('in');
});

test('turning edge peek off cancels a reveal that is still waiting on the dwell', async () => {
  await renderPeek(true);
  await restMouseOnStartEdge();
  await renderPeek(false);
  passDwell();
  expect(seen).toBe(false);

  await renderPeek(true);
  passDwell();
  expect(seen).toBe(false);
});

test('turning edge peek off closes a sidebar that is already peeking', async () => {
  await renderPeek(true);
  await restMouseOnStartEdge();
  passDwell();
  expect(seen).toBe('in');

  await renderPeek(false);
  expect(seen).toBe(false);
});

test('with edge peek off the start edge never reveals the sidebar', async () => {
  await renderPeek(false);
  await restMouseOnStartEdge();
  passDwell();
  expect(seen).toBe(false);
});
