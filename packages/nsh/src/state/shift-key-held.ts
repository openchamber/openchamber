import { signal, type Accessor } from "nsh";
import type { KeyEvent, MouseEvent } from "nsh";

const held = signal(false);

const follow = (event: KeyEvent | MouseEvent) => {
  if (held() !== event.modifiers.shift) held.set(event.modifiers.shift);
};
const release = () => {
  if (held()) held.set(false);
};

export const shiftKeyHeld: Accessor<boolean> = () => held();

export const shiftKeyListeners = {
  onMouseEnter: follow,
  onMouseMove: follow,
  onMouseLeave: release,
  onKeyDown: follow,
  onKeyUp: follow,
};
