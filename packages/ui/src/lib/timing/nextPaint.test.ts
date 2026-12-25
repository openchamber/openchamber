import { afterEach, beforeEach, expect, test } from 'bun:test';
import { installHookTestDom } from '@/components/session/sidebar/test-utils/testDom';
import { nextPaint } from './nextPaint';

let dom: ReturnType<typeof installHookTestDom>;
let frames: Array<() => void>;

beforeEach(() => {
  dom = installHookTestDom();
  frames = [];
  Object.assign(window, { requestAnimationFrame: (run: () => void) => frames.push(run), cancelAnimationFrame: () => undefined });
});

afterEach(() => dom.restore());

const settled = async (work: Promise<void>, ms: number): Promise<boolean> => (
  Promise.race([work.then(() => true), new Promise<boolean>((resolve) => { setTimeout(() => resolve(false), ms); })])
);

test('waits for the frame, then lets the work go on', async () => {
  const work = nextPaint();
  expect(await settled(work, 20)).toBe(false);
  for (const frame of frames) frame();
  expect(await settled(work, 20)).toBe(true);
});

test('a window that stops painting holds nothing back for long', async () => {
  expect(await settled(nextPaint(), 400)).toBe(true);
});
