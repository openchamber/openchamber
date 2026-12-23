import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { useSessionDisplayStore } from '@/stores/useSessionDisplayStore';
import { PauseClock } from './pause-clock';
import { createShimmerSlot } from './shimmer';
import { ShimmerText } from './shimmer-text';

let root: Root | null = null;
let host: HTMLElement;
let animatedBefore: boolean;
const originals = new Map<string, PropertyDescriptor | undefined>();

beforeEach(() => {
  const dom = new Window({ url: 'http://localhost' });
  const globals = { window: dom, document: dom.document, navigator: dom.navigator, IS_REACT_ACT_ENVIRONMENT: true };
  for (const [name, value] of Object.entries(globals)) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  animatedBefore = useSessionDisplayStore.getState().animatedActivityIndicators;
  useSessionDisplayStore.setState({ animatedActivityIndicators: true });
  host = document.createElement('div');
  root = createRoot(host);
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  useSessionDisplayStore.setState({ animatedActivityIndicators: animatedBefore });
  for (const [name, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
  originals.clear();
});

const render = (element: React.ReactNode) => act(async () => root?.render(element));

const labels = () => [...host.querySelectorAll<HTMLElement>('span')];
const shimmering = (label: HTMLElement) => label.hasAttribute('data-oc-shimmer');

test('a label stays plain and no timer runs while animated indicators are off', async () => {
  useSessionDisplayStore.setState({ animatedActivityIndicators: false });
  const setInterval = spyOn(window, 'setInterval');
  await render(<ShimmerText>Working</ShimmerText>);

  const [label] = labels();
  expect(shimmering(label)).toBe(false);
  expect(setInterval.mock.calls.length).toBe(0);
  setInterval.mockRestore();
});

test('labels keep the effect through a re-render without starting a timer', async () => {
  const setInterval = spyOn(window, 'setInterval');
  const view = (className: string) => (
    <>
      <ShimmerText className={className}>one</ShimmerText>
      <ShimmerText>two</ShimmerText>
    </>
  );
  await render(view('a'));
  expect(labels().map(shimmering)).toEqual([true, true]);

  await render(view('b'));
  expect(labels().every(shimmering)).toBe(true);
  expect(setInterval).not.toHaveBeenCalled();
  setInterval.mockRestore();
});

test('unmounting a label removes its shimmer', async () => {
  await render(<ShimmerText>Working</ShimmerText>);
  const [label] = labels();
  expect(shimmering(label)).toBe(true);

  await render(null);
  expect(shimmering(label)).toBe(false);
});

test('a slot shimmers one node at a time and releases the last node', () => {
  const slot = createShimmerSlot();
  const first = document.createElement('span');
  const second = document.createElement('span');

  slot(first);
  expect(shimmering(first)).toBe(true);

  slot(second);
  expect([shimmering(first), shimmering(second)]).toEqual([false, true]);

  slot(undefined);
  expect(shimmering(second)).toBe(false);
});

test('pausing the surface stops the effect and resuming restarts it', async () => {
  const view = (paused: boolean) => (
    <PauseClock paused={paused}>
      <ShimmerText>Working</ShimmerText>
    </PauseClock>
  );
  await render(view(true));
  expect(shimmering(labels()[0])).toBe(false);

  await render(view(false));
  expect(shimmering(labels()[0])).toBe(true);

  await render(view(true));
  expect(shimmering(labels()[0])).toBe(false);
});

test('switching the setting with a label on screen stops and restarts the effect', async () => {
  await render(<ShimmerText>Working</ShimmerText>);
  const [label] = labels();

  act(() => useSessionDisplayStore.setState({ animatedActivityIndicators: false }));
  expect(shimmering(label)).toBe(false);

  act(() => useSessionDisplayStore.setState({ animatedActivityIndicators: true }));
  expect(shimmering(label)).toBe(true);
});
