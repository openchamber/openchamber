import { keymap } from "nsh";
import type { KeyBindingOptions } from "nsh";

const shown: (() => void)[] = [];
const layers: (() => void)[] = [];

export function closeShownHint(): boolean {
  const close = shown.at(-1);
  close?.();
  return close !== undefined;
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

export function closeHintOnEscape(close: () => void, closeDialog: (() => void) | null): () => void {
  shown.push(close);
  const unbind = keymap.bind("escape", () => {
    close();
    (closeDialog ?? layers.at(-1))?.();
  }, { when: "notEditing", passThrough: closeDialog === null });
  return () => {
    const at = shown.lastIndexOf(close);
    if (at >= 0) shown.splice(at, 1);
    unbind();
  };
}
