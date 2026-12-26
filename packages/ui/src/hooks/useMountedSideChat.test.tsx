import { afterEach, beforeEach, expect, jest, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { installHookTestDom } from '@/components/session/sidebar/test-utils/testDom';
import { useMountedSideChat } from './useMountedSideChat';

let dom: ReturnType<typeof installHookTestDom>;
let root: Root;
let mounted = false;
let loads: Array<{ name: string; finish: () => void }> = [];
const load = (sessionId: string, directory: string) => new Promise<void>((finish) => { loads.push({ name: `${sessionId} in ${directory}`, finish }); });
type Props = Partial<Omit<Parameters<typeof useMountedSideChat>[0], 'load'>>;
const Probe = (props: Props) => {
  mounted = useMountedSideChat({ sessionId: 'a', directory: '/work', unreadReply: null, isOpen: false, released: true, shownElsewhere: false, load, ...props });
  return null;
};
const show = (props: Props = {}) => act(async () => root.render(<Probe {...props} />));
const pass = (ms: number) => act(async () => { jest.advanceTimersByTime(ms); });
const finishLoad = async () => {
  await act(async () => { loads.at(-1)?.finish(); });
  await pass(10);
};

beforeEach(() => {
  loads = [];
  mounted = false;
  dom = installHookTestDom();
  jest.useFakeTimers();
  root = createRoot(dom.container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  jest.useRealTimers();
  dom.restore();
});

const prepare = async () => {
  await pass(1_500);
  await finishLoad();
};

test('the last side chat is built before its first open, once its messages are there', async () => {
  await show();
  await pass(1_500);
  expect(loads.map((entry) => entry.name)).toEqual(['a in /work']);
  expect(mounted).toBe(false);
  await finishLoad();
  expect(mounted).toBe(true);
  await pass(120_000);
  expect(mounted).toBe(true);
  expect(loads).toHaveLength(1);
});

test('a chat passed through loads nothing, and a late answer for it builds nothing', async () => {
  await show();
  await pass(1_000);
  await show({ sessionId: 'b' });
  await pass(1_500);
  expect(loads.map((entry) => entry.name)).toEqual(['b in /work']);
  await show({ sessionId: 'c' });
  await finishLoad();
  expect(mounted).toBe(false);
});

test('a chat left with its project is prepared again on the way back, not mounted at once', async () => {
  await show();
  await prepare();
  await show({ sessionId: null, directory: '/other' });
  expect(mounted).toBe(false);
  await show();
  expect(mounted).toBe(false);
  await prepare();
  expect(mounted).toBe(true);
});

test('a chat just closed is not mounted at once on the way back to its project', async () => {
  await show({ isOpen: true, released: false });
  await show({ released: false });
  expect(mounted).toBe(true);
  await show({ released: false, sessionId: null, directory: '/other' });
  await show({ released: false });
  expect(mounted).toBe(false);
  await prepare();
  expect(mounted).toBe(true);
});

test('a waiting chat is built again for each unread reply, and after the main chat showed it', async () => {
  await show();
  await prepare();
  await show({ unreadReply: 20 });
  expect(mounted).toBe(false);
  await prepare();
  expect(mounted).toBe(true);
  await show({ unreadReply: 30 });
  expect(mounted).toBe(false);
  await prepare();
  expect(mounted).toBe(true);
  await show({ unreadReply: 30, shownElsewhere: true });
  expect(mounted).toBe(false);
  await pass(60_000);
  await show({ unreadReply: 30 });
  expect(mounted).toBe(false);
  await prepare();
  expect(mounted).toBe(true);
});

test('an opened chat stays mounted through its own replies and until it is released', async () => {
  await show({ unreadReply: 20 });
  await prepare();
  await show({ unreadReply: 20, isOpen: true, released: false });
  expect(mounted).toBe(true);
  await show({ isOpen: true, released: false });
  expect(mounted).toBe(true);
  await show({ released: false });
  expect(mounted).toBe(true);
  await show();
  expect(mounted).toBe(false);
  await prepare();
  expect(mounted).toBe(true);
});

test('a chat on another machine is left alone', async () => {
  await show({ directory: '/nodes/123456abcdef/work' });
  await pass(60_000);
  expect(loads).toEqual([]);
});
