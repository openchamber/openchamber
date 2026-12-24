import type { MouseEvent } from "nsh";
import { afterEach, beforeEach, describe, expect, jest, test } from "bun:test";

import { mouseRest } from "../../src/ui/mouse-rest";

const DELAY = 20;
const settled = () => jest.advanceTimersByTime(DELAY * 4);
const still = { control: false, alt: false, shift: false, platform: false, altGraph: false };

function mouse(x: number, y: number, modifiers = still): MouseEvent {
  return { position: { x, y }, pagePosition: { x, y }, modifiers, pressedButton: null, button: null, pointerType: "mouse", pressure: 0 };
}

function setup() {
  let shown = 0;
  const rest = mouseRest(DELAY, () => { shown += 1; });
  return { rest, on: rest.events, shown: () => shown };
}

describe("mouseRest", () => {
  beforeEach(() => { jest.useFakeTimers(); });
  afterEach(() => { jest.useRealTimers(); });

  test("a view that comes under a still mouse opens nothing until the mouse moves", () => {
    const { on, shown } = setup();
    on.onMouseEnter(mouse(10, 10));
    settled();
    expect(shown()).toBe(0);
    on.onMouseMove(mouse(14, 10));
    settled();
    expect(shown()).toBe(1);
  });

  test("a mouse that comes in by moving opens once it rests", () => {
    const { on, shown } = setup();
    on.onMouseEnter(mouse(10, 10));
    on.onMouseMove(mouse(10, 10));
    settled();
    expect(shown()).toBe(1);
  });

  test("a modifier key pressed over a still mouse is no move", () => {
    const { on, shown } = setup();
    on.onMouseEnter(mouse(10, 10));
    on.onMouseMove(mouse(10, 10, { ...still, shift: true }));
    on.onMouseMove(mouse(10, 10));
    settled();
    expect(shown()).toBe(0);
  });

  test("leaving before the wait ends opens nothing", () => {
    const { on, shown } = setup();
    on.onMouseEnter(mouse(10, 10));
    on.onMouseMove(mouse(12, 10));
    on.onMouseLeave();
    settled();
    expect(shown()).toBe(0);
  });

  test("once dismissed it stays closed until the mouse comes in again", () => {
    const { rest, on, shown } = setup();
    on.onMouseEnter(mouse(10, 10));
    rest.dismiss();
    on.onMouseMove(mouse(20, 10));
    settled();
    expect(shown()).toBe(0);
    on.onMouseLeave();
    on.onMouseEnter(mouse(10, 10));
    on.onMouseMove(mouse(10, 10));
    settled();
    expect(shown()).toBe(1);
  });
});
