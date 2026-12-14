import { expect, jest, test } from "bun:test";

import { createScrollHoverPause } from "../../../src/ported/hooks/useScrollHoverPause";

function mount() {
  let time = 1000;
  let paused = false;
  const pause = createScrollHoverPause((next) => { paused = next; }, () => time);
  return {
    ...pause,
    paused: (): boolean => paused,
    advance(ms: number) { time += ms; },
    wheel(nested = false, held = false) { pause.onWheel({ x: 0, y: 40 }, nested, held); },
  };
}

test("pauses only after wheel scroll and resets the deadline on subsequent scroll", () => {
  jest.useFakeTimers();
  const pause = mount();
  try {
    pause.onScroll();
    expect(pause.paused()).toBeFalsy();
    pause.wheel();
    pause.onScroll();
    expect(pause.paused()).toBeTruthy();
    jest.advanceTimersByTime(100);
    pause.advance(100);
    pause.wheel();
    pause.onScroll();
    jest.advanceTimersByTime(100);
    expect(pause.paused()).toBeTruthy();
    jest.advanceTimersByTime(50);
    expect(pause.paused()).toBeFalsy();
  } finally {
    pause.dispose();
    jest.useRealTimers();
  }
});

test("nested, horizontal, and expired wheel events do not arm a pause", () => {
  const pause = mount();
  pause.wheel(true);
  pause.onScroll();
  expect(pause.paused()).toBeFalsy();
  pause.onWheel({ x: 40, y: 2 }, false, false);
  pause.onScroll();
  expect(pause.paused()).toBeFalsy();
  pause.wheel();
  pause.advance(101);
  pause.onScroll();
  expect(pause.paused()).toBeFalsy();
});

test("movement and press between wheel and scroll cancel the pending pause", () => {
  const pause = mount();
  pause.wheel();
  pause.onPointerMove({ x: 3, y: 0 });
  pause.onScroll();
  expect(pause.paused()).toBeFalsy();
  pause.wheel();
  pause.onPointerDown();
  pause.onScroll();
  expect(pause.paused()).toBeFalsy();
});

test("movement, press, and disposal end a pause; a held button keeps it off", () => {
  const pause = mount();
  pause.wheel();
  pause.onScroll();
  pause.onPointerMove({ x: 0, y: 0 });
  expect(pause.paused()).toBeTruthy();
  pause.onPointerMove({ x: 0, y: 2 });
  expect(pause.paused()).toBeFalsy();
  pause.wheel();
  pause.onScroll();
  pause.onPointerDown();
  expect(pause.paused()).toBeFalsy();
  pause.wheel();
  pause.onScroll();
  expect(pause.paused()).toBeFalsy();
  pause.onPointerUp();
  pause.wheel(false, true);
  pause.onScroll();
  expect(pause.paused()).toBeFalsy();
  pause.wheel();
  pause.onScroll();
  expect(pause.paused()).toBeTruthy();
  pause.dispose();
  expect(pause.paused()).toBeFalsy();
});
