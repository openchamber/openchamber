import { afterEach, expect, test } from 'bun:test';
import { Window } from 'happy-dom';

const browser = new Window({ url: 'http://localhost/' });
Object.assign(globalThis, { window: browser, document: browser.document, localStorage: browser.localStorage, sessionStorage: browser.sessionStorage });
const { createMeasuredHeights } = await import('./measuredHeights');

const leavePage = () => browser.dispatchEvent(new browser.Event('pagehide'));

afterEach(() => browser.localStorage.clear());

test('a height measured before a window reload is known after it', () => {
  createMeasuredHeights('heights').set('page', 420);
  leavePage();
  expect(createMeasuredHeights('heights').get('page')).toBe(420);
  expect(createMeasuredHeights('heights').get('other')).toBeUndefined();
});

test('two windows keep each other\'s heights', () => {
  const main = createMeasuredHeights('heights');
  const mini = createMeasuredHeights('heights');
  main.set('main page', 100);
  mini.set('mini page', 200);
  leavePage();
  const reloaded = createMeasuredHeights('heights');
  expect([reloaded.get('main page'), reloaded.get('mini page')]).toEqual([100, 200]);
});

test('the oldest height leaves first and what an agent wrote stays out of storage', () => {
  const heights = createMeasuredHeights('heights');
  for (let index = 0; index <= 300; index += 1) heights.set(`secret ${index}`, index + 1);
  leavePage();
  const reloaded = createMeasuredHeights('heights');
  expect([reloaded.get('secret 0'), reloaded.get('secret 1'), reloaded.get('secret 300')]).toEqual([undefined, 2, 301]);
  expect(browser.localStorage.getItem('heights')).not.toContain('secret');
});

test('damaged storage reads as nothing measured', () => {
  browser.localStorage.setItem('heights', '{"page":');
  expect(createMeasuredHeights('heights').get('page')).toBeUndefined();
});

test('a forgotten height stays forgotten after a window reload', () => {
  const heights = createMeasuredHeights('heights');
  heights.set('page', 420);
  leavePage();
  heights.forget('page');
  leavePage();
  expect(createMeasuredHeights('heights').get('page')).toBeUndefined();
});
