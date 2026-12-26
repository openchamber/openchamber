import { cleanup, effect, inputModality, Keyboard, signal, untracked, View } from "nsh";
import type { JSX, ViewRef } from "nsh";

import { inPage } from "../../web/page/seam";

type FocusTarget = { focus(): void };

export function createDrawerFocus(drawer: { open: () => boolean; shown: () => boolean; giveBack?: () => void }) {
  let entry: ViewRef | null = null;
  let first: FocusTarget | null = null;
  let last: FocusTarget | null = null;
  let entering = false;
  const paged = inPage();
  let wasOpen = untracked(drawer.open);
  const inside = signal(false);
  effect(() => {
    if (!drawer.shown()) return;
    untracked(() => {
      if (inside()) return;
      entering = true;
      entry?.focus();
    });
  });
  effect(() => {
    const open = drawer.open();
    const closed = wasOpen && !open;
    const changed = wasOpen !== open;
    wasOpen = open;
    if (!changed) return;
    untracked(() => {
      const givesBack = closed && inside() && inputModality() !== "pointer";
      if (!givesBack || !drawer.giveBack || !paged) Keyboard.dismiss();
      if (closed) entering = false;
      if (givesBack) drawer.giveBack?.();
    });
  });
  cleanup(() => { entry = null; first = null; last = null; });
  const toLast = () => (last ?? first)?.focus();
  const stop = (onFocus: () => void, ref?: (node: ViewRef) => void) =>
    <View focusable ref={ref} onFocus={onFocus} class="absolute left-0 top-0 size-px opacity-0" />;
  return {
    first: (node: FocusTarget | null) => { first = node; },
    last: (node: FocusTarget | null) => { last = node; },
    onFocusIn: () => inside.set(true),
    onFocusOut: () => inside.set(false),
    loop: (content: () => JSX.Element) => <>
      {stop(toLast)}
      {stop(() => {
        if (entering) entering = false;
        else toLast();
      }, (node) => { entry = node; })}
      {content()}
      {stop(() => first?.focus())}
    </>,
  };
}
