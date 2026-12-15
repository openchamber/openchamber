import { afterEach, beforeEach, expect, test } from 'bun:test';
import { Window } from 'happy-dom';

import { guardKeyboard } from './frame-keyboard';

const PATCHED = ['window', 'document', 'HTMLElement', 'KeyboardEvent', 'MouseEvent'] as const;
const originals = new Map<string, PropertyDescriptor | undefined>();
let taken: boolean;
let requests: number[];
let guard: ReturnType<typeof guardKeyboard>;
let frame: HTMLIFrameElement;
let field: HTMLInputElement;

const pageTakesFocus = () => frame.focus();
const answer = (pressed: boolean) => guard.answer(requests[requests.length - 1], pressed);
const click = (node: HTMLElement, keepsFocus = false) => {
  const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
  node.dispatchEvent(press);
  if (keepsFocus) press.preventDefault();
  node.dispatchEvent(new MouseEvent('click', { bubbles: true }));
};

beforeEach(() => {
  const dom = new Window({ url: 'http://hub.test', settings: { disableIframePageLoading: true } });
  for (const key of PATCHED) {
    originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value: key === 'window' ? dom : dom[key] });
  }
  const box = document.createElement('div');
  frame = document.createElement('iframe');
  field = document.createElement('input');
  box.append(frame);
  document.body.append(box, field);
  taken = false;
  requests = [];
  guard = guardKeyboard(frame, ({ requestId }) => { requests.push(requestId); }, () => {
    taken = true;
    guard.stop();
    frame.remove();
  });
  field.focus();
});

afterEach(() => {
  guard.stop();
  for (const [key, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
});

const isFocused = (element: HTMLElement) => document.activeElement === element;

test('a click into the page right after typing in the field takes the focus there', () => {
  field.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
  pageTakesFocus();
  expect(requests).toHaveLength(1);
  answer(true);
  expect(taken).toBe(false);
  expect(isFocused(frame)).toBe(true);
});

test('a click into the page passes on the first press after a click in the page and focus back in the field', () => {
  pageTakesFocus();
  answer(true);
  expect(isFocused(frame)).toBe(true);

  field.focus();
  pageTakesFocus();
  expect(frame.style.pointerEvents).toBe('');
  expect(requests).toHaveLength(2);
  answer(true);
  expect(taken).toBe(false);
  expect(isFocused(frame)).toBe(true);
});

test('focus that goes to the page without a click in it goes back', () => {
  pageTakesFocus();
  answer(false);
  expect(taken).toBe(true);
  expect(isFocused(field)).toBe(true);
});

test('a click in the page, and Tab, take the focus there', () => {
  pageTakesFocus();
  answer(true);
  expect(isFocused(frame)).toBe(true);

  field.focus();
  field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
  pageTakesFocus();
  expect(requests).toHaveLength(1);
  expect(taken).toBe(false);
  expect(isFocused(frame)).toBe(true);
});

test('a page that takes the focus between two keys took it, whatever it says of a click', () => {
  field.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
  pageTakesFocus();
  answer(false);
  expect(taken).toBe(true);
  expect(isFocused(field)).toBe(true);
});

test('a page that still holds the focus after a click in a field of the app took it, even when the field moves the focus itself', () => {
  pageTakesFocus();
  answer(true);
  const button = document.createElement('button');
  document.body.append(button);
  click(button, true);
  expect(taken).toBe(false);
  click(field, true);
  expect(taken).toBe(true);
  expect(isFocused(field)).toBe(true);
});

for (const currentFirst of [false, true]) {
  test(`only the current focus transfer can be answered (current answer first: ${currentFirst})`, () => {
    pageTakesFocus();
    field.focus();
    pageTakesFocus();
    expect(requests).toHaveLength(2);
    const [stale, current] = requests;
    const oldAnswer = () => guard.answer(stale, false);
    const currentAnswer = () => guard.answer(current, true);
    if (currentFirst) {
      currentAnswer();
      oldAnswer();
    } else {
      oldAnswer();
      currentAnswer();
    }
    expect(taken).toBe(false);
    expect(isFocused(frame)).toBe(true);
  });
}

test('releasing Tab in the field leaves no permission for a later focus transfer', () => {
  field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
  field.dispatchEvent(new KeyboardEvent('keyup', { key: 'Tab', bubbles: true }));
  pageTakesFocus();
  expect(requests).toHaveLength(1);
  answer(false);
  expect(taken).toBe(true);
  expect(isFocused(field)).toBe(true);
});
