import { afterEach, expect, test } from 'bun:test';

import { guestPaneVisibility } from './guestPaneVisibility';

const original = Object.getOwnPropertyDescriptor(globalThis, 'HTMLElement');
afterEach(() => {
  if (original) Object.defineProperty(globalThis, 'HTMLElement', original);
  else Reflect.deleteProperty(globalThis, 'HTMLElement');
});

test('a browser with inert keeps the hidden extension pane transparent and inert', () => {
  Object.defineProperty(globalThis, 'HTMLElement', { configurable: true, value: { prototype: { inert: false } } });
  expect(guestPaneVisibility(false)).toEqual({ className: 'opacity-0 pointer-events-none', inert: true });
});

test('a browser without inert falls back to display:none', () => {
  Object.defineProperty(globalThis, 'HTMLElement', { configurable: true, value: { prototype: {} } });
  expect(guestPaneVisibility(false)).toEqual({ className: 'hidden', inert: false });
  expect(guestPaneVisibility(true)).toEqual({ className: undefined, inert: false });
});
