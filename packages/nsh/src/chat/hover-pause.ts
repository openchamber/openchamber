import { cleanup, signal } from "nsh";
import type { MouseEvent, Point, WheelEvent } from "nsh";

import { createScrollHoverPause } from "../ported/hooks/useScrollHoverPause";

const RESTING = { pointerEvents: "none" } as const;

export function createHoverPause() {
  const paused = signal(false);
  const pressed = signal(false);
  const pause = createScrollHoverPause((next) => paused.set(next));
  let pointer: Point = { x: 0, y: 0 };
  cleanup(pause.dispose);

  const release = () => {
    pressed.set(false);
    pause.onPointerUp();
  };
  const moved = ({ pagePosition, pressedButton }: Pick<MouseEvent, "pagePosition" | "pressedButton">) => {
    if (pressedButton === null && pressed()) release();
    pause.onPointerMove({ x: pagePosition.x - pointer.x, y: pagePosition.y - pointer.y });
    pointer = pagePosition;
  };

  return {
    contentStyle: () => (paused() ? RESTING : undefined),
    wheel({ delta, pagePosition }: Pick<WheelEvent, "delta" | "pagePosition">) {
      pointer = pagePosition;
      pause.onWheel(delta, false, pressed());
    },
    scrolled: () => pause.onScroll(),
    press() {
      pressed.set(true);
      pause.onPointerDown();
    },
    release,
    moved: () => (paused() || pressed() ? moved : undefined),
  };
}
