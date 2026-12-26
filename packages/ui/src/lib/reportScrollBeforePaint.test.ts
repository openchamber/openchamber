import { afterEach, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { reportScrollBeforePaint } from './reportScrollBeforePaint';

const dom = new Window({ url: 'http://localhost' });
const originals = new Map<string, PropertyDescriptor | undefined>();
const replaceGlobal = (name: string, value: unknown) => {
  if (!originals.has(name)) originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
};

afterEach(async () => {
  for (const [name, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
  await dom.happyDOM.close();
});

test('a step that is painted before its scroll event is reported in the same frame, and a still list stops asking for frames', () => {
  const frames = new Map<number, FrameRequestCallback>();
  let lastFrame = 0;
  replaceGlobal('document', dom.document);
  replaceGlobal('Event', dom.Event);
  replaceGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { frames.set(++lastFrame, callback); return lastFrame; });
  replaceGlobal('cancelAnimationFrame', (id: number) => { frames.delete(id); });
  const runFrame = () => {
    const due = [...frames.values()];
    frames.clear();
    due.forEach((callback) => callback(0));
  };
  const scroller = document.createElement('div');
  const reported: number[] = [];
  const stop = reportScrollBeforePaint(scroller);
  scroller.addEventListener('scroll', () => { reported.push(scroller.scrollTop); });

  expect(frames.size).toBe(0);
  scroller.scrollTop = 40;
  scroller.dispatchEvent(new Event('scroll'));
  scroller.scrollTop = 3487;
  runFrame();
  expect(reported.at(-1)).toBe(3487);
  scroller.scrollTop = 27002;
  runFrame();
  expect(reported.at(-1)).toBe(27002);
  for (let still = 0; still < 5; still += 1) runFrame();
  expect(frames.size).toBe(0);

  scroller.dispatchEvent(new Event('scroll'));
  stop();
  expect(frames.size).toBe(0);
});
