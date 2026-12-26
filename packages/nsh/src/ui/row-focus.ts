import { computed, signal, untracked, type ViewRef } from "nsh";

export function rowFocus(locked: () => boolean, busy: () => boolean = () => false) {
  const held = signal(false);
  const parts = new Map<string, ViewRef>();
  let pressed: string | null = null;
  return {
    disabled: computed(() => locked() || (busy() && !held())),
    ref: (part: string) => (view: ViewRef) => {
      parts.set(part, view);
      if (pressed === part) untracked(() => view.focus());
    },
    press: (part: string, act: () => void) => {
      if (untracked(() => locked() || busy())) return;
      pressed = part;
      held.set(true);
      parts.get(part)?.focus();
      act();
    },
    onFocusOut: () => {
      pressed = null;
      held.set(false);
    },
  };
}
