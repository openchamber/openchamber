import { expect, test } from 'bun:test';
import { Window } from 'happy-dom';

import { closeAllBackLayers, closeTopmostBackLayer, registerBackLayer } from './mobileBackLayers';

test('closing all back layers closes every open sheet, topmost first', () => {
  const closed: string[] = [];
  const unregisterSheet = registerBackLayer(() => closed.push('attach sheet'));
  const unregisterDialog = registerBackLayer(() => closed.push('dialog'));

  closeAllBackLayers();

  expect(closed).toEqual(['dialog', 'attach sheet']);
  unregisterDialog();
  unregisterSheet();
});

test('Back steps a layer back, while closing all layers dismisses it outright', () => {
  const page = new Window();
  const globals = { document: globalThis.document, Element: globalThis.Element, HTMLElement: globalThis.HTMLElement };
  Object.assign(globalThis, { document: page.document, Element: page.Element, HTMLElement: page.HTMLElement });
  const steps: string[] = [];
  const unregister = registerBackLayer(() => steps.push('picture back to fit'), () => steps.push('viewer closed'));

  expect(closeTopmostBackLayer()).toBe(true);
  closeAllBackLayers();

  expect(steps).toEqual(['picture back to fit', 'viewer closed']);
  unregister();
  Object.assign(globalThis, globals);
});
