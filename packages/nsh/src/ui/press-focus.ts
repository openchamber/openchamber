import { cleanup, platform } from "nsh";
import type { ViewRef } from "nsh";

const touch = platform.idiom === "phone" || platform.idiom === "pad";

let focused: ViewRef | null = null;
let returning: ViewRef | null = null;
let releasing: ViewRef | null = null;
let keeping = false;
const removed = new WeakSet<ViewRef>();

export const focusedButton = (): ViewRef | null => focused;

export function noteButtonFocus(node: ViewRef | null): void {
  focused = node;
}

export function noteButtonBlur(node: ViewRef | null): void {
  if (focused === node) focused = null;
}

export function noteButtonRemoved(node: ViewRef | null): void {
  if (node) removed.add(node);
  noteButtonBlur(node);
}

function focusButton(node: ViewRef | null): void {
  focused = node;
  node?.focus();
}

export function focusOnPress(node: ViewRef | null): void {
  if (touch) return;
  releasing = null;
  if (focused !== node) focusButton(node);
}

export function returnButtonFocus(node: ViewRef): void {
  returning = node;
  requestAnimationFrame(() => {
    if (returning !== node) return;
    returning = null;
    if (removed.has(node)) return;
    focusButton(node);
  });
}

export function releaseButtonFocus(): void {
  returning = null;
  if (!focused || keeping) return;
  releasing = focused;
  requestAnimationFrame(() => {
    const node = releasing;
    releasing = null;
    if (node && node === focused) node.blur();
  });
}

export function keepButtonFocusThroughPress(): void {
  releasing = null;
  keeping = true;
  requestAnimationFrame(() => { keeping = false; });
}

export function createPressFocus() {
  let view: ViewRef | null = null;
  cleanup(() => noteButtonRemoved(view));
  return {
    ref: (node: ViewRef) => {
      if (view !== node) noteButtonBlur(view);
      view = node;
    },
    onPressDown: () => focusOnPress(view),
    onFocus: () => noteButtonFocus(view),
    onBlur: () => noteButtonBlur(view),
  };
}
