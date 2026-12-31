import { afterEach, beforeEach, expect, test } from 'bun:test';
import { Window } from 'happy-dom';

import { resolveAnnotationOverlayTheme } from './overlayTheme';

const NAMES = ['window', 'document'] as const;
let originals: Array<PropertyDescriptor | undefined>;
let dom: Window;
let reducedTransparency = false;

beforeEach(() => {
  reducedTransparency = false;
  dom = new Window({ url: 'http://localhost' });
  Object.assign(dom, {
    matchMedia: (query: string) => ({ matches: reducedTransparency && query.includes('prefers-reduced-transparency') }),
  });
  originals = NAMES.map((name) => Object.getOwnPropertyDescriptor(globalThis, name));
  Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: dom });
  Object.defineProperty(globalThis, 'document', { configurable: true, writable: true, value: dom.document });
});

afterEach(() => {
  dom.close();
  NAMES.forEach((name, index) => {
    const original = originals[index];
    if (original) Object.defineProperty(globalThis, name, original);
    else Reflect.deleteProperty(globalThis, name);
  });
});

test('the overlay glass follows the theme, and falls back to the dark glass without tokens', () => {
  expect(resolveAnnotationOverlayTheme().glassFilter).toBe('blur(26px) brightness(0.56) saturate(1.65)');

  const style = dom.document.documentElement.style;
  style.setProperty('--oc-glass-blur', '22px');
  style.setProperty('--oc-glass-brightness', '1.15');
  style.setProperty('--oc-glass-saturation', '1.2');
  expect(resolveAnnotationOverlayTheme().glassFilter).toBe('blur(22px) brightness(1.15) saturate(1.2)');
});

test('reduced transparency drops the filter', () => {
  reducedTransparency = true;
  expect(resolveAnnotationOverlayTheme().glassFilter).toBe('none');
});
