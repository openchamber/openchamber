import { cleanup, signal, untracked } from "nsh";
import type { MouseEvent, ViewRef } from "nsh";

export function createHeldRow() {
  const held = signal<string | null>(null);
  let at: MouseEvent["pagePosition"] | null = null;
  let node: ViewRef | null = null;
  let menuMovedAway = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  cleanup(() => clearTimeout(timer));

  const drop = () => {
    clearTimeout(timer);
    menuMovedAway = false;
    node = null;
    held.set(null);
  };
  const rests = (event: MouseEvent) => at?.x === event.pagePosition.x && at.y === event.pagePosition.y;
  const pointer = (event: MouseEvent) => {
    if (rests(event)) return;
    at = event.pagePosition;
    const left = menuMovedAway ? node : null;
    drop();
    left?.blur();
  };
  return {
    isHeld: (row: string) => held() === row,
    hold: (row: string, view: ViewRef | null) => {
      drop();
      node = view;
      held.set(row);
    },
    pointer,
    leave: (row: string, event: MouseEvent) => {
      if (!rests(event)) return pointer(event);
      if (untracked(held) !== row) return;
      menuMovedAway = true;
      timer = setTimeout(() => {
        timer = undefined;
        node?.focus();
      }, 0);
    },
    focusOut: (row: string) => {
      if (untracked(held) === row && timer === undefined) drop();
    },
  };
}
