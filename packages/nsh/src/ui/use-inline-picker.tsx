import { computed, effect, keyboardFrame, Overlay, signal, Text, untracked, View, windowSize } from "nsh";
import type { Accessor, JSX, ViewRef } from "nsh";

import { placeCaretPopup } from "@/components/inline-picker/placement";

import { GlassPopupMotion } from "./glass-popup-motion";

export interface InlinePickerHandle {
  hasResults?: () => boolean;
  takesTab?: () => boolean;
  handleKeyDown: (key: string) => boolean | void;
}

export type InlinePickerMatch = { from: number; query: string };

export type InlinePickerStyle = { width: number; maxHeight: number; marginBottom: number; top?: number; bottom?: "auto" };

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
  rightToLeft?: boolean;
  textClass?: string;
  testID?: string;
};

export type InlinePickerControls = {
  sync: (value: string, caret: number, typed?: boolean) => void;
  close: () => void;
  handleKeyDown: (event: InlinePickerKeyEvent) => boolean;
  picker: () => JSX.Element;
  isOpen: Accessor<boolean>;
  passesTab: Accessor<boolean>;
  takesKeys: Accessor<boolean>;
};

type OpenPicker = { picker: InlinePicker; match: InlinePickerMatch };

const PICKER_KEYS = new Set(["Enter", "Tab", "Escape", "ArrowUp", "ArrowDown"]);
const GAP = 6;
const NO_SIZE: InlinePickerStyle = { width: 0, maxHeight: 0, marginBottom: 0 };

const navigationKey = (event: InlinePickerKeyEvent): string | null => {
  if (!event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return null;
  const key = event.key.toLowerCase();
  if (key === "n") return "ArrowDown";
  if (key === "p") return "ArrowUp";
  return null;
};

export function useInlinePicker(host: InlinePickerHost): InlinePickerControls {
  const open = signal<OpenPicker | null>(null);
  const list = signal<InlinePickerHandle | null>(null);
  const frame = signal<ViewRef | null>(null);
  const frameAt = signal<{ left: number; right: number; top: number } | null>(null);
  const marker = signal<ViewRef | null>(null);
  const tokenSize = signal<{ text: string; width: number } | null>(null);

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

  const token = computed(() => {
    const current = open();
    return current ? untracked(host.getText).slice(current.match.from, current.match.from + current.match.query.length + 1) : "";
  });

  const measureFrame = () => {
    const view = untracked(frame);
    if (!view) return;
    void view.measure().then((box) => {
      if (!box || view !== untracked(frame)) return;
      frameAt.set({ left: box.pagePosition.x, right: box.pagePosition.x + box.bounds.size.width, top: box.pagePosition.y });
    }, () => undefined);
  };
  effect(() => {
    if (!open()) return;
    host.caretCoords(host.getCaret());
    measureFrame();
  });

  const trigger = computed((previous?: { from: number; coords: CaretCoords } | null) => {
    const current = open();
    if (!current) return null;
    const { from } = current.match;
    const known = host.caretCoords(from);
    if (known) return { from, coords: known };
    const caret = host.caretCoords(host.getCaret());
    const size = tokenSize();
    if (!caret || size?.text !== token()) return previous?.from === from ? previous : null;
    return { from, coords: { ...caret, left: host.rightToLeft ? caret.left + size.width : caret.left - size.width } };
  });

  const placed = computed(() => {
    const current = open();
    const caret = trigger()?.coords;
    const bounds = frameAt();
    if (!current || !caret || !bounds) return null;
    const at = placeCaretPopup({
      caret,
      caretBottom: host.caretCoords(host.getCaret())?.bottom,
      bounds,
      limits: { top: 0, bottom: windowSize().height - keyboardFrame().height },
      width: current.picker.width,
      rightToLeft: host.rightToLeft,
    });
    const above = at.place === "above";
    const size = { width: at.width, maxHeight: at.maxHeight, marginBottom: 0 };
    return {
      left: at.left - bounds.left,
      top: (above ? caret.top : at.top - GAP - 1) - bounds.top,
      placement: above ? "top" as const : "bottom" as const,
      style: above ? size : { ...size, top: 0, bottom: "auto" as const },
    };
  });

  const shown = computed(() => (placed() ? open()?.picker ?? null : null));
  effect(() => {
    if (!shown()) list.set(null);
  });
  effect(() => {
    if (open()) return;
    frameAt.set(null);
    tokenSize.set(null);
  });

  const handleKeyDown = (event: InlinePickerKeyEvent): boolean => {
    const current = list();
    if (!current || !takesKeys()) return false;
    const key = navigationKey(event) ?? (PICKER_KEYS.has(event.key) && !event.shiftKey ? event.key : null);
    if (!key || current.handleKeyDown(key) === false) return false;
    event.preventDefault();
    event.stopPropagation();
    return true;
  };

  const popup = () => {
    const showing = shown();
    const anchor = marker();
    if (!showing || !anchor) return null;
    return (
      <Overlay anchor={anchor} placement={placed()?.placement ?? "top"} align="start" offset={GAP}>
        <GlassPopupMotion pace="brief" testID={host.testID} class="flex-col" style={{ width: placed()?.style.width }}>
          {untracked(() => showing.render({
            ref: (handle) => list.set(handle),
            get query() { return open()?.match.query ?? ""; },
            get style() { return placed()?.style ?? NO_SIZE; },
            close,
            write,
          }))}
        </GlassPopupMotion>
      </Overlay>
    );
  };

  const isOpen = computed(() => open() !== null);
  const picker = () => {
    if (!isOpen()) return null;
    return (
      <>
        <View ref={(view) => { frame.set(view); measureFrame(); }} accessibilityElementsHidden onLayout={measureFrame}
          class="pointer-events-none absolute inset-x-0 top-0 h-px opacity-0">
          <View ref={(view) => marker.set(view)} class="absolute h-px"
            style={{ left: placed()?.left ?? 0, top: placed()?.top ?? 0, width: placed()?.style.width ?? 0 }} />
        </View>
        <View accessibilityElementsHidden class="pointer-events-none absolute start-0 top-0 opacity-0"
          onLayout={({ bounds }) => tokenSize.set({ text: token(), width: bounds.size.width })}>
          <Text class={`whitespace-nowrap ${host.textClass ?? "text-[14px] leading-[20px]"}`}>{token()}</Text>
        </View>
        {popup}
      </>
    );
  };

  const passesTab = () => open() !== null && (list()?.hasResults?.() === false || list()?.takesTab?.() === false);
  const takesKeys = () => {
    const current = list();
    return open() !== null && current !== null && current.hasResults?.() !== false;
  };
  return { sync, close, handleKeyDown, picker, isOpen, passesTab, takesKeys };
}
