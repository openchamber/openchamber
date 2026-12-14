import { Overlay, signal, View } from "nsh";
import type { Accessor, Bounds, JSX } from "nsh";

export interface InlinePickerHandle {
  hasResults?: () => boolean;
  handleKeyDown: (key: string) => void;
}

export type InlinePickerMatch = { from: number; query: string };

export type InlinePickerStyle = { width: number; maxHeight: number };

export type InlinePickerRenderProps = {
  ref: (handle: InlinePickerHandle | null) => void;
  query: string;
  style: InlinePickerStyle;
  close: () => void;
  write: (text: string) => void;
};

export interface InlinePicker {
  id: string;
  match: (value: string, caret: number) => InlinePickerMatch | null;
  typedOnly?: boolean;
  width: number;
  render: (props: InlinePickerRenderProps) => JSX.Element;
}

export type CaretCoords = { top: number; bottom: number; left: number };

export type InlinePickerBounds = { left: number; right: number };

export type InlinePickerKeyEvent = {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  preventDefault: () => void;
  stopPropagation: () => void;
};

export type InlinePickerHost = {
  pickers: readonly InlinePicker[];
  getText: () => string;
  getCaret: () => number;
  replaceRange: (from: number, to: number, insert: string) => void;
  caretCoords: (position: number) => CaretCoords | null;
  getBounds?: () => InlinePickerBounds | null;
  rightToLeft?: boolean;
  testID?: string;
};

export type InlinePickerControls = {
  sync: (value: string, caret: number, typed?: boolean) => void;
  close: () => void;
  handleKeyDown: (event: InlinePickerKeyEvent) => boolean;
  picker: () => JSX.Element;
  isOpen: Accessor<boolean>;
};

type OpenPicker = { picker: InlinePicker; match: InlinePickerMatch };

const PICKER_KEYS = new Set(["Enter", "Tab", "Escape", "ArrowUp", "ArrowDown"]);
const GAP = 6;
const MAX_HEIGHT = 260;

const navigationKey = (event: InlinePickerKeyEvent): string | null => {
  if (!event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return null;
  const key = event.key.toLowerCase();
  if (key === "n") return "ArrowDown";
  if (key === "p") return "ArrowUp";
  return null;
};

export function useInlinePicker(host: InlinePickerHost): InlinePickerControls {
  const open = signal<OpenPicker | null>(null);
  let list: InlinePickerHandle | null = null;

  const sync = (value: string, caret: number, typed = true) => {
    const current = open();
    for (const picker of host.pickers) {
      const match = picker.match(value, caret);
      if (!match) continue;
      if (picker.typedOnly && !typed && current?.picker !== picker) continue;
      if (current?.picker === picker && current.match.from === match.from && current.match.query === match.query) return;
      open.set({ picker, match });
      return;
    }
    if (current) open.set(null);
  };

  const close = () => open.set(null);

  const write = (text: string) => {
    const current = open();
    open.set(null);
    if (!current) return;
    const caret = host.getCaret();
    const match = current.picker.match(host.getText(), caret);
    if (match) host.replaceRange(match.from, caret, text);
  };

  const handleKeyDown = (event: InlinePickerKeyEvent): boolean => {
    if (!open() || !list || list.hasResults?.() === false) return false;
    const key = navigationKey(event) ?? (PICKER_KEYS.has(event.key) && !event.shiftKey ? event.key : null);
    if (!key) return false;
    event.preventDefault();
    event.stopPropagation();
    list.handleKeyDown(key);
    return true;
  };

  const anchor = (from: number): Bounds | null => {
    const caret = host.caretCoords(from);
    if (!caret) return null;
    return { origin: { x: caret.left, y: caret.top }, size: { width: 1, height: Math.max(1, caret.bottom - caret.top) } };
  };

  const picker = () => {
    const current = open();
    if (!current) return null;
    const box = anchor(current.match.from);
    if (!box) return null;
    const bounds = host.getBounds?.();
    const width = Math.max(0, bounds ? Math.min(current.picker.width, bounds.right - bounds.left) : current.picker.width);
    return (
      <Overlay anchor={box} placement="top" align={host.rightToLeft ? "end" : "start"} offset={GAP}>
        <View testID={host.testID} class="flex-col" style={{ width }}>
          {current.picker.render({
            ref: (handle) => {
              list = handle;
            },
            query: current.match.query,
            style: { width, maxHeight: MAX_HEIGHT },
            close,
            write,
          })}
        </View>
      </Overlay>
    );
  };

  return { sync, close, handleKeyDown, picker, isOpen: () => open() !== null };
}
