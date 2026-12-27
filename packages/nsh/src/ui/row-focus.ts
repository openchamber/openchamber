import { computed, effect, signal, untracked, type ViewRef } from "nsh";

export function rowFocus(locked: () => boolean, busy: () => boolean = () => false) {
  const held = signal(false);
  const stop = signal(false);
  const disabled = computed(() => locked() || (busy() && !held()));
  const parts = new Map<string, ViewRef>();
  let pressed: string | null = null;
  const replaced = (view?: ViewRef | null) => view !== undefined && parts.get("row") !== view;
  const place = () => (pressed !== null && untracked(disabled) ? "row" : pressed);
  effect(() => {
    disabled();
    const part = place();
    if (part !== null) untracked(() => parts.get(part)?.focus());
  });
  return {
    disabled,
    keepsFocus: computed(() => held() && disabled()),
    stop,
    leave: (view: ViewRef | null) => {
      if (replaced(view)) return;
      pressed = null;
      stop.set(false);
    },
    ref: (part: string) => (view: ViewRef) => {
      parts.set(part, view);
      if (place() === part) untracked(() => view.focus());
    },
    press: (part: string, act: () => void) => {
      if (untracked(() => locked() || busy())) return;
      pressed = part;
      held.set(true);
      stop.set(true);
      parts.get(part)?.focus();
      act();
    },
    onFocusOut: (view?: ViewRef | null) => {
      if (replaced(view)) return;
      pressed = null;
      held.set(false);
    },
  };
}
