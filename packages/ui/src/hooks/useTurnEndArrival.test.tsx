import React, { act } from 'react';
import { afterAll, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { useTurnEndArrival } from './useTurnEndArrival';

const dom = new Window({ url: 'http://turn-end-arrival.test' });
const frames: FrameRequestCallback[] = [];
const originals = new Map<string, PropertyDescriptor | undefined>();
for (const [name, value] of Object.entries({
  window: Object.assign(dom, {
    requestAnimationFrame: (run: FrameRequestCallback) => frames.push(run),
    cancelAnimationFrame: (id: number) => { frames[id - 1] = () => {}; },
  }),
  document: dom.document, IS_REACT_ACT_ENVIRONMENT: true,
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

const atEndList = () => ({ getState: () => ({ data: [0], scroll: 1400, scrollLength: 600, contentLength: 2000, positionAtIndex: () => 0, sizeAtIndex: () => 2000 }) });

const mount = async () => {
  const { createRoot } = await import('react-dom/client');
  const listRef = React.createRef<ReturnType<typeof atEndList>>();
  listRef.current = atEndList();
  const isAtEndRef = { current: false };
  const userGenerationRef = { current: 3 };
  const followStoppedAtGenerationRef = React.createRef<number>();
  followStoppedAtGenerationRef.current = 3;
  const reports: boolean[] = [];
  const host = document.createElement('div');
  const root = createRoot(host);
  const render = (sessionIsWorking: boolean) => act(async () => root.render(<Probe sessionIsWorking={sessionIsWorking} />));
  function Probe({ sessionIsWorking }: { sessionIsWorking: boolean }) {
    useTurnEndArrival({ sessionIsWorking, listRef, isAtEndRef, userGenerationRef, followStoppedAtGenerationRef, onIsAtEndChange: (value) => { reports.push(value); } });
    return null;
  }
  const frame = () => { for (const run of frames.splice(0)) run(0); };
  return { listRef, reports, render, frame, unmount: () => act(async () => root.unmount()) };
};

test('a turn ending with the reader at the end reports it in the next frame, not during the commit', async () => {
  const stand = await mount();
  await stand.render(true);
  await stand.render(false);
  expect(stand.reports).toEqual([]);
  stand.frame();
  expect(stand.reports).toEqual([true]);
  await stand.unmount();
});

test('the check is dropped when the list changes before the frame, as on a session switch', async () => {
  const stand = await mount();
  await stand.render(true);
  await stand.render(false);
  stand.listRef.current = atEndList();
  stand.frame();
  expect(stand.reports).toEqual([]);
  await stand.unmount();
});
