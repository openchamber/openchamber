import { keymap } from "nsh";
import type { KeyBindingOptions } from "nsh";

const shown: (() => void)[] = [];
const layers: (() => void)[] = [];

export function closeShownHint(): boolean {
  const close = shown.at(-1);
  close?.();
  return close !== undefined;
}

const listeners = new Set<() => void>();

export function onUnclaimedEscape(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function tellUnclaimedEscape(): void {
  for (const listener of [...listeners]) listener();
}

export function closeTopLayer(): void {
  layers.at(-1)?.();
}

export function bindEscapeWithHint(close: () => void, options?: KeyBindingOptions): () => void {
  layers.push(close);
  const unbind = keymap.bind("escape", close, options);
  return () => {
    const at = layers.lastIndexOf(close);
    if (at >= 0) layers.splice(at, 1);
    unbind();
  };
}

function bindShownHint(close: () => void, escape: () => void, options: KeyBindingOptions): () => void {
  shown.push(close);
  const unbind = keymap.bind("escape", escape, options);
  return () => {
    const at = shown.lastIndexOf(close);
    if (at >= 0) shown.splice(at, 1);
    unbind();
  };
}

export function closeHintOnEscape(close: () => void, closeDialog: (() => void) | null): () => void {
  return bindShownHint(close, () => {
    close();
    (closeDialog ?? closeTopLayer)();
  }, { when: "notEditing", passThrough: closeDialog === null });
}

export function closeFocusedHintOnEscape(close: () => void): () => void {
  return bindShownHint(close, close, { when: "always", overFocused: true, passThrough: true });
}
