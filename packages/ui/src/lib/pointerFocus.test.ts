import { beforeEach, expect, test } from 'bun:test';
import { Window } from 'happy-dom';

const dom = new Window();
Object.assign(globalThis, { window: dom, document: dom.document, Element: dom.Element });

const { installPointerFocus } = await import('./pointerFocus');
installPointerFocus();

let region: HTMLElement;
let text: HTMLElement;
let outside: HTMLElement;

const press = (target: Element) => target.dispatchEvent(new window.PointerEvent('pointerdown', { bubbles: true }));
const key = (target: Element, name: string, init: KeyboardEventInit = {}) =>
  target.dispatchEvent(new window.KeyboardEvent('keydown', { key: name, bubbles: true, ...init }));
const arrive = (target: Element) => target.dispatchEvent(new window.FocusEvent('focusin', { bubbles: true }));
const quiet = () => region.hasAttribute('data-pointer-focus');

beforeEach(() => {
  document.body.innerHTML = '<div data-focus-region=""><p>text</p></div><button>outside</button>';
  region = document.querySelector<HTMLElement>('[data-focus-region]')!;
  text = document.querySelector('p')!;
  outside = document.querySelector('button')!;
});

test('a pressed area stays without an outline through keys and a return of focus', () => {
  press(text);
  arrive(region);
  for (const name of [' ', 'ArrowDown', 'Shift']) key(region, name);
  arrive(region);
  expect(quiet()).toBe(true);
});

test('Tab and Shift+Tab bring the outline back, and the next press removes it', () => {
  press(text);
  key(outside, 'Tab', { shiftKey: true });
  arrive(region);
  expect(quiet()).toBe(false);
  press(text);
  expect(quiet()).toBe(true);
});

test('switching windows with Alt+Tab or Cmd+Tab is not an arrival by Tab', () => {
  press(text);
  key(region, 'Tab', { altKey: true });
  arrive(region);
  key(region, 'Tab', { metaKey: true });
  arrive(region);
  expect(quiet()).toBe(true);
});

test('a press inside nested areas keeps the outline off every one of them, and Tab returns only its own', () => {
  document.body.innerHTML = '<div data-focus-region=""><section data-focus-region=""><p>text</p></section></div>';
  const [outer, inner] = [...document.querySelectorAll<HTMLElement>('[data-focus-region]')];
  press(document.querySelector('p')!);
  arrive(outer);
  key(outer, 'ArrowDown');
  expect([outer, inner].map((area) => area.hasAttribute('data-pointer-focus'))).toEqual([true, true]);
  key(outer, 'Tab');
  arrive(inner);
  expect([outer, inner].map((area) => area.hasAttribute('data-pointer-focus'))).toEqual([true, false]);
});
