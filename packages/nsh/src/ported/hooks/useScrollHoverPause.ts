import { useEffect, useMemo, useState } from "react";
import type { Point } from "nsh";

const REST_MS = 150;
const WHEEL_SCROLL_MS = 100;

export function createScrollHoverPause(
  setPaused: (paused: boolean) => void,
  now = () => performance.now(),
) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let wheelAt = Number.NEGATIVE_INFINITY;
  let pressed = false;

  const resume = () => {
    clearTimeout(timer);
    timer = undefined;
    setPaused(false);
  };
  const interrupt = () => {
    wheelAt = Number.NEGATIVE_INFINITY;
    resume();
  };

  return {
    onWheel(delta: Point, nested: boolean, buttonHeld: boolean) {
      wheelAt = pressed || buttonHeld || nested || Math.abs(delta.x) > Math.abs(delta.y)
        ? Number.NEGATIVE_INFINITY : now();
    },
    onScroll() {
      if (pressed || now() - wheelAt > WHEEL_SCROLL_MS) return;
      setPaused(true);
      clearTimeout(timer);
      timer = setTimeout(resume, REST_MS);
    },
    onPointerMove(movement: Point) {
      if (movement.x !== 0 || movement.y !== 0) interrupt();
    },
    onPointerDown() {
      pressed = true;
      interrupt();
    },
    onPointerUp() { pressed = false; },
    dispose() {
      pressed = false;
      interrupt();
    },
  };
}

export function useScrollHoverPause() {
  const [paused, setPaused] = useState(false);
  const actions = useMemo(() => createScrollHoverPause(setPaused), []);
  useEffect(() => actions.dispose, [actions]);
  return { paused, ...actions };
}
