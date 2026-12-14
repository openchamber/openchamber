import { useCallback, useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import type { Bounds, InputRef, JSX, KeyEvent } from "nsh";
import { getDropdownNavigationKey } from "@/components/ui/dropdown-navigation";

type EditOrigin = "typing" | "paste" | "drop";

export function isPastedInput(origin: EditOrigin): boolean {
  return origin === "paste" || origin === "drop";
}

type Selection = { start: number; end: number };
type FieldState = { value: string; selection: Selection };
type Match = { from: number; query: string };
type ListHandle = { hasResults?: () => boolean; handleKeyDown: (key: string) => void };

export type InlinePicker = {
  id: string;
  match: (value: string, caret: number) => Match | null;
  typedOnly?: boolean;
  width: number;
  render: (input: {
    ref: (list: ListHandle | null) => void;
    query: string;
    close: () => void;
    write: (text: string) => void;
  }) => JSX.Element;
};

const KEYS = ["Enter", "Tab", "Escape", "ArrowUp", "ArrowDown"] as const;
const CAPTURE_KEYS = ["enter", "tab", "escape", "up", "down", "ctrl+n", "ctrl+p"] as const;

export function useTextareaInlinePicker(
  fieldRef: RefObject<InputRef | null>,
  pickers: readonly InlinePicker[],
  enabled = true,
) {
  const [open, setOpen] = useState<{ picker: InlinePicker; match: Match } | null>(null);
  const [anchor, setAnchor] = useState<Bounds | null>(null);
  const field = useRef<FieldState | null>(null);
  const list = useRef<ListHandle | null>(null);
  const active = useRef(open);
  const close = useCallback(() => {
    active.current = null;
    setOpen(null);
  }, []);

  useEffect(() => {
    if (!enabled) close();
  }, [close, enabled]);

  function sync(next: FieldState, typed: boolean) {
    field.current = next;
    if (enabled && next.selection.start === next.selection.end) {
      for (const picker of pickers) {
        const existing = active.current;
        if (picker.typedOnly && !typed && existing?.picker !== picker) continue;
        const match = picker.match(next.value, next.selection.start);
        if (!match) continue;
        if (existing?.picker === picker && existing.match.from === match.from && existing.match.query === match.query) return;
        active.current = { picker, match };
        setOpen(active.current);
        return;
      }
    }
    close();
  }

  const write = useCallback((text: string) => {
    const current = active.current;
    const state = field.current;
    const input = fieldRef.current;
    close();
    if (!current || !input || !state || state.selection.start !== state.selection.end) return;
    const caret = state.selection.start;
    const match = current.picker.match(state.value, caret);
    if (!match) return;
    input.focus();
    input.setSelection(match.from, caret);
    input.insertText(text);
  }, [close, fieldRef]);

  function handleKeyDown(event: KeyEvent, composing: boolean): boolean {
    if (!enabled || composing || !active.current || !list.current || list.current.hasResults?.() === false) return false;
    const { key, code, modifiers } = event;
    const navigation = getDropdownNavigationKey({
      key, code, ctrlKey: modifiers.control, metaKey: modifiers.platform,
      altKey: modifiers.alt, shiftKey: modifiers.shift,
    });
    const picked = navigation ?? (!modifiers.shift && KEYS.find((candidate) => candidate === key));
    if (!picked) return false;
    list.current.handleKeyDown(picked);
    return true;
  }

  return {
    picker: enabled && open && anchor ? { ...open, anchor, width: open.picker.width, close, write } : null,
    captureKeys: enabled && open && anchor ? CAPTURE_KEYS : "none" as const,
    setList: (handle: ListHandle | null) => { list.current = handle; },
    onInput: (next: FieldState, origin: EditOrigin) => sync(next, !isPastedInput(origin)),
    onCaretMove: (next: FieldState, pageBounds: Bounds) => { setAnchor(pageBounds); sync(next, false); },
    onBlur: close,
    handleKeyDown,
  };
}
