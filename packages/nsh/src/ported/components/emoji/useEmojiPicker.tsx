import { effect, keymap, signal, untracked } from "nsh";
import type { Bounds, InputHostProps, InputRef } from "nsh";

import { direction } from "../../../lib/i18n";
import { emojiInlinePicker } from "../../../ui/emoji-inline-picker";
import { useInlinePicker } from "../../../ui/use-inline-picker";

const EMOJI_ONLY = [emojiInlinePicker];

type FieldRef = { readonly current: InputRef | null };
type Selection = { start: number; end: number };
type Bindings = Pick<InputHostProps, "onChange" | "onSelectionChange" | "onCaretMove" | "onPaste" | "onCompositionChange"> & {
  onFocus: () => void;
  onBlur: () => void;
};
type Options = {
  value?: () => string;
  replaceRange?: (from: number, to: number, insertion: string) => void;
  textClass?: string;
  testID?: string;
};

function caretAfterEdit(previous: string, next: string, selection: Selection): number {
  const suffix = previous.slice(selection.end);
  const end = next.length - suffix.length;
  if (end >= selection.start && next.startsWith(previous.slice(0, selection.start)) && next.endsWith(suffix)) return end;
  let previousEnd = previous.length;
  let nextEnd = next.length;
  while (previousEnd > 0 && nextEnd > 0 && previous[previousEnd - 1] === next[nextEnd - 1]) {
    previousEnd -= 1;
    nextEnd -= 1;
  }
  return nextEnd;
}

export function useEmojiPicker(fieldRef: FieldRef, enabled: boolean | (() => boolean) = true, options: Options = {}) {
  const focused = signal(false);
  const composing = signal(false);
  const anchor = signal<Bounds | null>(null);
  const allowed = () => enabled === true || (enabled !== false && enabled());
  let value = "";
  let selection: Selection = { start: 0, end: 0 };
  let pasted = false;
  const text = () => untracked(() => options.value?.()) ?? value;

  const controls = useInlinePicker({
    pickers: EMOJI_ONLY,
    getText: text,
    getCaret: () => selection.start,
    replaceRange: (from, to, insertion) => {
      if (options.replaceRange) {
        options.replaceRange(from, to, insertion);
        return;
      }
      const field = fieldRef.current;
      if (!field) return;
      field.focus();
      field.setSelection(from, to);
      field.insertText(insertion);
    },
    caretCoords: (position) => {
      const caret = anchor();
      if (!caret || position !== selection.start) return null;
      const { origin, size } = caret;
      return { left: origin.x, top: origin.y, bottom: origin.y + size.height };
    },
    get rightToLeft() { return direction() === "rtl"; },
    get textClass() { return options.textClass; },
    get testID() { return options.testID; },
  });

  const sync = (typed: boolean) => {
    if (!untracked(allowed) || !untracked(focused) || selection.start !== selection.end || selection.start > text().length) controls.close();
    else controls.sync(text(), selection.start, typed);
  };
  const press = (key: string, ctrlKey = false) => () => {
    controls.handleKeyDown({
      key, ctrlKey, metaKey: false, altKey: false, shiftKey: false,
      preventDefault: () => undefined, stopPropagation: () => undefined,
    });
  };

  effect(() => {
    if (!allowed()) controls.close();
  });
  effect(() => {
    if (!controls.takesKeys() || !anchor() || composing()) return;
    return keymap.bind(
      {
        up: press("ArrowUp"), down: press("ArrowDown"), enter: press("Enter"), tab: press("Tab"), escape: press("Escape"),
        "ctrl+p": press("p", true), "ctrl+n": press("n", true),
      },
      { when: "always", repeat: true, forFocus: true, overFocused: true },
    );
  });

  const input: Bindings = {
    onFocus: () => {
      value = text();
      selection = { start: value.length, end: value.length };
      focused.set(true);
    },
    onBlur: () => {
      focused.set(false);
      pasted = false;
      controls.close();
    },
    onChange: ({ value: next }) => {
      const end = caretAfterEdit(value, next, selection);
      const typed = !pasted;
      pasted = false;
      value = next;
      selection = { start: end, end };
      sync(typed);
    },
    onPaste: ({ text }) => { pasted = text.length > 0; },
    onSelectionChange: (next) => {
      value = text();
      selection = next;
      sync(false);
    },
    onCaretMove: ({ pageBounds }) => anchor.set(pageBounds),
    onCompositionChange: ({ composing: next }) => composing.set(next),
  };

  return { input, picker: controls.picker };
}
