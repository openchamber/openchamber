import { afterEach, beforeEach, expect, jest, setSystemTime, spyOn, test } from 'bun:test';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { useSessionDisplayStore } from '@/stores/useSessionDisplayStore';
import { PauseClock } from './pause-clock';
import { createShimmerSlot, shimmerPosition } from './shimmer';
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
  jest.useFakeTimers();
  setSystemTime(0);
  host = document.createElement('div');
  root = createRoot(host);
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  jest.useRealTimers();
  setSystemTime();
  useSessionDisplayStore.setState({ animatedActivityIndicators: animatedBefore });
  for (const [name, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
  originals.clear();
});

const render = (element: React.ReactNode) => act(async () => root?.render(element));

const advance = (milliseconds: number) => act(async () => {
  jest.advanceTimersByTime(milliseconds);
});

const labels = () => [...host.querySelectorAll<HTMLElement>('span')];
const shimmering = (label: HTMLElement) => label.hasAttribute('data-oc-shimmer');
const position = (label: HTMLElement) => label.style.getPropertyValue('background-position-x');

test('the highlight crosses the label in 2.5 s and wraps with none showing, mirrored right to left', () => {
  const sweep = (rtl: boolean) => [0, 250, 1250, 2250, 2500].map((now) => shimmerPosition(now, rtl));
  expect(sweep(false)).toEqual(['100%', '90%', '50%', '10%', '100%']);
  expect(sweep(true)).toEqual(['0%', '10%', '50%', '90%', '0%']);
});

test('a label stays plain and no timer runs while animated indicators are off', async () => {
  useSessionDisplayStore.setState({ animatedActivityIndicators: false });
  const setInterval = spyOn(window, 'setInterval');
  await render(<ShimmerText>Working</ShimmerText>);
  await advance(1000);

  const [label] = labels();
  expect(shimmering(label)).toBe(false);
  expect(position(label)).toBe('');
  expect(setInterval.mock.calls.length).toBe(0);
  setInterval.mockRestore();
});

test('labels sweep together on one timer and keep the effect through a re-render', async () => {
  const setInterval = spyOn(window, 'setInterval');
  const view = (className: string) => (
    <>
      <ShimmerText className={className}>one</ShimmerText>
      <ShimmerText>two</ShimmerText>
    </>
  );
  await render(view('a'));
  expect(labels().map(position)).toEqual(['100%', '100%']);

  await advance(250);
  expect(labels().map(position)).toEqual(['90%', '90%']);

  await render(view('b'));
  expect(labels().every(shimmering)).toBe(true);
  expect(setInterval.mock.calls.map((call) => call[1])).toEqual([50]);
  setInterval.mockRestore();
});

test('a late tick lands where the clock says and a label that joins mid-sweep is in phase', async () => {
  await render(<ShimmerText>one</ShimmerText>);
  // A long task: the clock moves on and no tick runs.
  setSystemTime(1000);
  await advance(50);
  expect(position(labels()[0])).toBe('58%');

  await render(<><ShimmerText>one</ShimmerText><ShimmerText>two</ShimmerText></>);
  expect(labels().map(position)).toEqual(['58%', '58%']);
});

test('the last label to go stops the timer and leaves nothing painted', async () => {
  const clearInterval = spyOn(window, 'clearInterval');
  await render(<ShimmerText>Working</ShimmerText>);
  const [label] = labels();
  expect(shimmering(label)).toBe(true);

  await render(null);
  expect(shimmering(label)).toBe(false);
  expect(position(label)).toBe('');
  expect(clearInterval.mock.calls.length).toBe(1);
  clearInterval.mockRestore();
});

test('a slot shimmers one node at a time and stops the clock when it empties', async () => {
  const clearInterval = spyOn(window, 'clearInterval');
  const slot = createShimmerSlot();
  const first = document.createElement('span');
  const second = document.createElement('span');

  slot(first);
  expect(shimmering(first)).toBe(true);

  slot(second);
  await advance(250);
  expect([shimmering(first), position(first), shimmering(second), position(second)]).toEqual([false, '', true, '90%']);

  slot(undefined);
  expect(shimmering(second)).toBe(false);
  expect(clearInterval.mock.calls.length).toBe(1);
  clearInterval.mockRestore();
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
  const clearInterval = spyOn(window, 'clearInterval');

  act(() => useSessionDisplayStore.setState({ animatedActivityIndicators: false }));
  expect(shimmering(label)).toBe(false);
  expect(clearInterval.mock.calls.length).toBe(1);
  clearInterval.mockRestore();

  act(() => useSessionDisplayStore.setState({ animatedActivityIndicators: true }));
  expect(shimmering(label)).toBe(true);
  expect(position(label)).toBe('100%');
  await advance(250);
  expect(position(label)).toBe('90%');
});

test('the highlight crosses the label the other way right to left', async () => {
  await render(<div dir="rtl"><ShimmerText>Working</ShimmerText></div>);
  const [label] = labels();
  expect(position(label)).toBe('0%');

  await advance(250);
  expect(position(label)).toBe('10%');
});
