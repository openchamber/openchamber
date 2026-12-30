import { afterEach, beforeEach, expect, test } from 'bun:test';
import { Window } from 'happy-dom';

import { swallowLateTap, swallowRepeatTap } from './swallowRepeatTap';

const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
const previousElement = Object.getOwnPropertyDescriptor(globalThis, 'Element');
let browser: Window;
let arrived: number;

beforeEach(() => {
  browser = new Window({ url: 'http://localhost' });
  Object.defineProperty(globalThis, 'window', { configurable: true, value: browser });
  Object.defineProperty(globalThis, 'Element', { configurable: true, value: browser.Element });
  arrived = 0;
  browser.document.body.addEventListener('click', () => { arrived += 1; });
});

const tap = (detail = 1) => swallowRepeatTap({ clientX: 100, clientY: 100, timeStamp: 1000, detail });

afterEach(async () => {
  if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow);
  else Reflect.deleteProperty(globalThis, 'window');
  if (previousElement) Object.defineProperty(globalThis, 'Element', previousElement);
  else Reflect.deleteProperty(globalThis, 'Element');
  await browser.happyDOM.close();
});

const click = (clientX: number, clientY: number, timeStamp: number, detail = 1) => {
  const event = new browser.MouseEvent('click', { bubbles: true, cancelable: true, clientX, clientY, detail });
  Object.defineProperty(event, 'timeStamp', { value: timeStamp });
  browser.document.body.dispatchEvent(event);
  return { arrived, prevented: event.defaultPrevented };
};

test('drops a click on the spot until 400ms have passed', () => {
  tap();
  expect(click(100, 100, 1400)).toEqual({ arrived: 0, prevented: true });
  expect(click(100, 100, 1401)).toEqual({ arrived: 1, prevented: false });
});

test('drops a click up to 36px away in any direction and lets one farther away through', () => {
  tap();
  expect(click(136, 100, 1100).arrived).toBe(0);
  expect(click(100, 64, 1100).arrived).toBe(0);
  expect(click(130, 130, 1100).arrived).toBe(1);
  expect(click(100, 137, 1100).arrived).toBe(2);
});

test('still drops a click on the spot after one elsewhere went through', () => {
  tap();
  expect(click(200, 100, 1100).arrived).toBe(1);
  expect(click(100, 100, 1200).arrived).toBe(1);
});

test('lets a key press through and still drops the next tap', () => {
  tap();
  expect(click(100, 100, 1100, 0).arrived).toBe(1);
  expect(click(100, 100, 1100).arrived).toBe(1);
});

test('does not start on a key press', () => {
  tap(0);
  expect(click(100, 100, 1100).arrived).toBe(1);
});

test('drops a tap only inside the place a button just left', () => {
  const now = performance.now();
  swallowLateTap({ left: 82, right: 118, top: 82, bottom: 118, width: 36 });
  expect(click(119, 100, now + 100).arrived).toBe(1);
  expect(click(118, 100, now + 100)).toEqual({ arrived: 1, prevented: true });
  expect(click(100, 100, now + 100, 0).arrived).toBe(2);
  expect(click(100, 100, now + 5000).arrived).toBe(3);
});

test('lets a tap through when the second button is back in that place', () => {
  const now = performance.now();
  const button = browser.document.createElement('button');
  button.className = 'composer-alternate-send';
  browser.document.body.append(button);
  swallowLateTap({ left: 82, right: 118, top: 82, bottom: 118, width: 36 });
  button.addEventListener('click', () => { arrived += 10; });
  const tapped = new browser.MouseEvent('click', { bubbles: true, cancelable: true, clientX: 100, clientY: 100, detail: 1 });
  Object.defineProperty(tapped, 'timeStamp', { value: now + 100 });
  button.dispatchEvent(tapped);
  expect(arrived).toBe(11);
});

test('a button hidden for lack of space leaves no place to guard', () => {
  swallowLateTap({ left: 0, right: 0, top: 0, bottom: 0, width: 0 });
  expect(click(0, 0, performance.now()).arrived).toBe(1);
});
