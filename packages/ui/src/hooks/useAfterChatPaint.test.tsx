import { afterEach, beforeEach, expect, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { create } from 'zustand';
import { noteServerEvents } from '@/sync/server-event-turn';
import { installHookTestDom } from '@/components/session/sidebar/test-utils/testDom';
import { runNextTask } from '@/lib/timing/runNextTask';
import { useAfterChatPaint } from './useAfterChatPaint';

const useList = create<{ order: string; title: string }>(() => ({ order: 'a', title: 'one' }));
const drawn: string[] = [];

const Steps = () => {
  const shown = useAfterChatPaint({ order: useList((state) => state.order) });
  const next = useAfterChatPaint({ rows: `rows of ${shown.order}` }, 1);
  drawn.push(`${shown.order}:${next.rows}`);
  return null;
};

const List = () => {
  const shown = useAfterChatPaint({ order: useList((state) => state.order), title: useList((state) => state.title) });
  drawn.push(`${shown.order}:${shown.title}`);
  return null;
};

const nextTask = () => new Promise<void>((resolve) => { runNextTask(resolve); });
const frames: FrameRequestCallback[] = [];
const paint = async () => {
  for (const frame of frames.splice(0)) frame(0);
  await nextTask();
};
let dom: ReturnType<typeof installHookTestDom>;
let root: Root;

beforeEach(async () => {
  dom = installHookTestDom();
  frames.length = 0;
  Object.assign(globalThis, { requestAnimationFrame: (run: FrameRequestCallback) => frames.push(run), cancelAnimationFrame: () => undefined });
  root = createRoot(dom.container);
  useList.setState({ order: 'a', title: 'one' });
  await act(async () => root.render(<List />));
  drawn.length = 0;
});

afterEach(async () => {
  await act(async () => root.unmount());
  dom.restore();
});

test('a change the server brought shows after the next paint, in one render with what followed it', async () => {
  await act(async () => {
    noteServerEvents();
    useList.setState({ order: 'b' });
  });
  await act(async () => {
    noteServerEvents();
    useList.setState({ title: 'two' });
  });
  await act(paint);
  expect(drawn.filter((shown) => shown !== 'a:one')).toEqual(['b:two']);
});

test("the user's own change shows at once and takes along what was waiting", async () => {
  await act(nextTask);
  await act(async () => useList.setState({ order: 'c' }));
  expect(drawn).toEqual(['c:one']);
  await act(paint);
  expect(drawn).toEqual(['c:one']);
});

test('what follows a held change takes a frame of its own', async () => {
  await act(async () => root.render(<Steps />));
  drawn.length = 0;
  await act(async () => {
    noteServerEvents();
    useList.setState({ order: 'd' });
  });
  await act(paint);
  expect(drawn.at(-1)).toBe('d:rows of a');
  await act(paint);
  expect(drawn.at(-1)).toBe('d:rows of d');
  await act(nextTask);
  await act(async () => useList.setState({ order: 'e' }));
  expect(drawn.at(-1)).toBe('e:rows of e');
});

test('changes that keep coming never draw two steps in one frame', async () => {
  await act(async () => root.render(<Steps />));
  drawn.length = 0;
  for (const order of ['f', 'g', 'h', 'i']) {
    await act(async () => {
      noteServerEvents();
      useList.setState({ order });
    });
    await act(paint);
  }
  await act(paint);
  await act(paint);
  const steps = drawn.filter((shown, index) => shown !== drawn[index - 1]);
  expect(steps.at(-1)).toBe('i:rows of i');
  for (let index = 1; index < steps.length; index += 1) {
    const [order, rows] = steps[index].split(':');
    const [previousOrder, previousRows] = steps[index - 1].split(':');
    expect(order !== previousOrder && rows !== previousRows).toBe(false);
  }
});

test('what a held step changes elsewhere waits too, and lets nothing else through', async () => {
  const seen: string[] = [];
  const Rows = () => {
    const shown = useAfterChatPaint({ order: useList((state) => state.order) });
    const next = useAfterChatPaint({ rows: `rows of ${shown.order}`, index: `index of ${shown.order}` }, 1);
    const last = useAfterChatPaint({ ...next, side: `side of ${shown.order}` }, 2);
    seen.push(`${last.rows}, ${last.index}, ${last.side}`);
    return null;
  };
  await act(async () => root.render(<Rows />));
  const before = seen.at(-1);
  await act(async () => {
    noteServerEvents();
    useList.setState({ order: 'z' });
  });
  await act(paint);
  await act(paint);
  expect(seen.at(-1)).toBe(before);
  await act(paint);
  expect(seen.at(-1)).toBe('rows of z, index of z, side of z');
});

test('a window hidden before the paint does not hold the list back', async () => {
  await act(async () => {
    noteServerEvents();
    useList.setState({ order: 'h' });
  });
  Object.assign(document, { hidden: true });
  await act(() => new Promise((resolve) => { setTimeout(resolve, 150); }));
  expect(drawn.at(-1)).toBe('h:one');

  await act(async () => {
    noteServerEvents();
    useList.setState({ order: 'i' });
  });
  await act(nextTask);
  expect(drawn.at(-1)).toBe('i:one');
});
