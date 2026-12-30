import { afterEach, beforeEach, expect, jest, test } from 'bun:test';
import { installHookTestDom } from '@/components/session/sidebar/test-utils/testDom';
import { nextPaint } from './nextPaint';
import { runNextTask } from './runNextTask';

let dom: ReturnType<typeof installHookTestDom>;
let frames: Array<() => void>;

const holdFrames = () => {
  Object.assign(window, { requestAnimationFrame: (run: () => void) => frames.push(run), cancelAnimationFrame: () => undefined });
};

beforeEach(() => {
  dom = installHookTestDom();
  frames = [];
  holdFrames();
});

afterEach(() => dom.restore());

test('waits for the frame, then lets the work go on', async () => {
  let painted = false;
  const work = nextPaint().then(() => { painted = true; });
  await new Promise<void>((resolve) => { runNextTask(resolve); });
  expect(painted).toBe(false);
  for (const frame of frames) frame();
  await work;
  expect(painted).toBe(true);
});

test('a window that stops painting holds nothing back for long', async () => {
  jest.useFakeTimers();
  holdFrames();
  try {
    let released = false;
    const work = nextPaint().then(() => { released = true; });
    jest.advanceTimersByTime(99);
    await Promise.resolve();
    expect(released).toBe(false);
    jest.advanceTimersByTime(1);
    await work;
    expect(released).toBe(true);
  } finally {
    jest.useRealTimers();
  }
});
