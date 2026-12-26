import { afterEach, beforeEach, expect, jest, test } from 'bun:test';
import { installHookTestDom } from '@/components/session/sidebar/test-utils/testDom';
import { betweenPaints } from './betweenPaints';

let dom: ReturnType<typeof installHookTestDom>;
let frames: Map<number, () => void>;
let runs: number;

const paint = () => {
  const due = [...frames.values()];
  frames.clear();
  for (const frame of due) frame();
};

beforeEach(() => {
  jest.useFakeTimers();
  dom = installHookTestDom();
  frames = new Map();
  runs = 0;
  let last = 0;
  Object.assign(window, {
    requestAnimationFrame: (run: () => void) => { last += 1; frames.set(last, run); return last; },
    cancelAnimationFrame: (id: number) => { frames.delete(id); },
    setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout,
  });
});

afterEach(() => {
  jest.useRealTimers();
  dom.restore();
});

test('runs once in the free time after the paint', () => {
  betweenPaints(() => { runs += 1; });
  jest.advanceTimersByTime(1);
  expect(runs).toBe(0);
  paint();
  expect(runs).toBe(0);
  jest.advanceTimersByTime(1);
  expect(runs).toBe(1);
  paint();
  jest.advanceTimersByTime(200);
  expect(runs).toBe(1);
});

test('a page too busy to reach the task runs it before the very next paint', () => {
  betweenPaints(() => { runs += 1; });
  paint();
  paint();
  expect(runs).toBe(1);
});

test('a page that stops painting still runs it, and a cancelled one never does', () => {
  betweenPaints(() => { runs += 1; });
  jest.advanceTimersByTime(100);
  expect(runs).toBe(1);
  const cancel = betweenPaints(() => { runs += 1; });
  paint();
  cancel();
  paint();
  jest.advanceTimersByTime(200);
  expect(runs).toBe(1);
});
