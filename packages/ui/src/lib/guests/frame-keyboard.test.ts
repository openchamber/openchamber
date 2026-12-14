import { afterEach, beforeEach, expect, test } from 'bun:test';
import { Window } from 'happy-dom';

import { guardKeyboard } from './frame-keyboard';

const PATCHED = ['window', 'document', 'HTMLElement', 'KeyboardEvent', 'MouseEvent', 'matchMedia'] as const;
const originals = new Map<string, PropertyDescriptor | undefined>();
let taken: boolean;
let guard: ReturnType<typeof guardKeyboard>;
let frame: HTMLIFrameElement;
let field: HTMLInputElement;

const pageTakesFocus = () => frame.focus();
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
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value: key === 'window' ? dom : key === 'matchMedia' ? () => ({ matches: true }) : dom[key] });
  }
  const box = document.createElement('div');
  frame = document.createElement('iframe');
  field = document.createElement('input');
  box.append(frame);
  document.body.append(box, field);
  taken = false;
  guard = guardKeyboard(frame, () => {}, () => {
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

test('the page takes no press, and no focus, while an earlier click in it is fresh', () => {
  guard.answer(true);
  expect(frame.style.pointerEvents).toBe('none');
  pageTakesFocus();
  expect(taken).toBe(true);
  expect(isFocused(field)).toBe(true);
});

test('focus that goes to the page without a click in it goes back', () => {
  guard.answer(false);
  expect(frame.style.pointerEvents).toBe('');
  pageTakesFocus();
  guard.answer(false);
  expect(taken).toBe(true);
  expect(isFocused(field)).toBe(true);
});

test('a click in the page, and Tab, take the focus there', () => {
  guard.answer(false);
  pageTakesFocus();
  guard.answer(true);
  expect(isFocused(frame)).toBe(true);

  field.focus();
  guard.answer(false);
  field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
  pageTakesFocus();
  expect(taken).toBe(false);
});

test('a page that takes the focus between two keys took it, whatever it says of a click', () => {
  guard.answer(false);
  field.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
  pageTakesFocus();
  expect(taken).toBe(true);
});

test('a page that still holds the focus after a click in a field of the app took it, even when the field moves the focus itself', () => {
  guard.answer(false);
  pageTakesFocus();
  guard.answer(true);
  const button = document.createElement('button');
  document.body.append(button);
  click(button, true);
  expect(taken).toBe(false);
  click(field, true);
  expect(taken).toBe(true);
  expect(isFocused(field)).toBe(true);
});
