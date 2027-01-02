import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';

import { getRowTooltipOffset, pickRowTooltipPlacement, TOOLTIP_COLLISION_PADDING } from './useModelPickerSectionRail';

let dom: Window;
let saved: Map<string, PropertyDescriptor | undefined>;

beforeEach(() => {
  dom = new Window({ url: 'http://localhost', width: 1200, height: 800 });
  saved = new Map();
  const values = {
    window: dom,
    document: dom.document,
    DOMRect: dom.DOMRect,
  };
  for (const [name, value] of Object.entries(values)) {
    saved.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
});

afterEach(async () => {
  for (const [name, descriptor] of saved) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
  await dom.happyDOM.abort();
  dom.close();
});

const setViewportWidth = (width: number) => {
  Object.defineProperty(dom.document.documentElement, 'clientWidth', { configurable: true, get: () => width });
  Object.defineProperty(dom.window, 'innerWidth', { configurable: true, get: () => width });
};

const buildRow = (rowLeft: number, rowWidth: number, railWidth: number, railPad: number, dir: 'ltr' | 'rtl' = 'ltr') => {
  const outer = document.createElement('div');
  outer.setAttribute('dir', dir);
  const rail = document.createElement('div');
  rail.setAttribute('data-model-picker-rail', 'true');
  const list = document.createElement('div');
  const row = document.createElement('div');
  list.appendChild(row);
  outer.append(rail, list);
  document.body.appendChild(outer);
  const railLeft = dir === 'rtl' ? rowLeft + rowWidth + railPad : rowLeft - railPad - railWidth;
  rail.getBoundingClientRect = () => new DOMRect(railLeft, 60, railWidth, 300);
  row.getBoundingClientRect = () => new DOMRect(rowLeft, 100, rowWidth, 28);
  return { row, railLeft, railRight: railLeft + railWidth };
};

describe('model picker details card placement', () => {
  test('uses rail-aware offset on the left and plain offset on the right so flips never mix them', () => {
    setViewportWidth(1200);
    const { row, railLeft } = buildRow(520, 348, 44, 4);
    expect(getRowTooltipOffset('left', row, true)).toBe(64);
    expect(getRowTooltipOffset('right', row, true)).toBe(20);
    expect(getRowTooltipOffset('left', row, true)).toBe(520 - railLeft + 16);
  });

  test('hides the card instead of picking an overlapping side when scaled card width exceeds 320px', () => {
    document.documentElement.style.fontSize = '19.2px';
    setViewportWidth(1060);
    const { row } = buildRow(343, 355, 52.8, 4.8);
    expect(pickRowTooltipPlacement(row, true)).toBeNull();
  });

  test('places the card outside the measured rail edge and inside the viewport at 120% font size', () => {
    document.documentElement.style.fontSize = '19.2px';
    setViewportWidth(1200);
    const { row, railLeft } = buildRow(560, 355, 52.8, 4.8);
    const placement = pickRowTooltipPlacement(row, true);
    expect(placement?.side).toBe('left');
    const offset = getRowTooltipOffset('left', row, true);
    const cardRight = row.getBoundingClientRect().left - offset;
    const cardLeft = cardRight - 20 * 19.2;
    expect(cardRight).toBeLessThanOrEqual(railLeft - 16 + 0.01);
    expect(cardLeft).toBeGreaterThanOrEqual(TOOLTIP_COLLISION_PADDING);
  });

  test('keeps the rail clearance on the right for RTL layouts and on the left otherwise', () => {
    setViewportWidth(1400);
    const { row, railRight } = buildRow(400, 348, 44, 4, 'rtl');
    expect(getRowTooltipOffset('right', row, true)).toBeCloseTo(railRight - row.getBoundingClientRect().right + 16, 5);
    expect(getRowTooltipOffset('left', row, true)).toBe(20);
    const placement = pickRowTooltipPlacement(row, true);
    expect(placement?.side).toBe('right');
    expect(placement && placement.offset).toBeGreaterThan(20);
  });

  test('without a rail both sides use the plain row offset and respect collision padding', () => {
    setViewportWidth(360);
    const row = document.createElement('div');
    document.body.appendChild(row);
    row.getBoundingClientRect = () => new DOMRect(10, 100, 340, 28);
    expect(getRowTooltipOffset('left', row, false)).toBe(20);
    expect(getRowTooltipOffset('right', row, false)).toBe(20);
    expect(pickRowTooltipPlacement(row, false)).toBeNull();
  });
});
