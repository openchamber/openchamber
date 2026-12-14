import { useEffect, useMemo, useRef } from "react";
import type { RefObject } from "react";
import { platform } from "nsh";
import type { Modifiers, PointerType } from "nsh";

import type { DiffFindWordRequest } from "@/components/views/pierreDiff/types";

export type DiffLineHit = {
  lineNumber: number;
  side: DiffFindWordRequest["side"];
  numberColumn: boolean;
};
export type SelectedLineRange = {
  start: number;
  end: number;
  side?: DiffFindWordRequest["side"];
  endSide?: DiffFindWordRequest["side"];
};

type Pointer = {
  pointerId: number;
  pointerType: PointerType;
  button: number;
  modifiers: Modifiers;
  hit: DiffLineHit | null;
};

type LineClick = {
  button: number;
  modifiers: Modifiers;
  hit: DiffLineHit;
  hasTextSelection: boolean;
  word?: Pick<DiffFindWordRequest, "word" | "spanStart">;
};

type LineSelectionGesturesInput = {
  enableComments: boolean;
  onFindWordRequest: ((request: DiffFindWordRequest) => void) | undefined;
  selectionRef: RefObject<SelectedLineRange | null>;
  commentTextRef: RefObject<string>;
  editingDraftIdRef: RefObject<string | null>;
  isApplyingSelectionRef: RefObject<boolean>;
  setSelection: (range: SelectedLineRange | null) => void;
  setCommentText: (text: string) => void;
  applySelection: (range: SelectedLineRange) => void;
  paintSelection: (range: SelectedLineRange | null) => void;
  clearTextSelection?: () => void;
  onContentDragChange?: (active: boolean) => void;
};

type ContentDrag = {
  pointerId: number;
  anchor: DiffLineHit;
  range: SelectedLineRange | null;
};

export function createLineSelectionGestures(read: () => LineSelectionGesturesInput, commandModifier: "platform" | "control") {
  let drag: ContentDrag | null = null;
  let dragged = false;
  let highlighted: SelectedLineRange | null = null;

  const paint = (range: SelectedLineRange | null) => {
    const input = read();
    const flag = input.isApplyingSelectionRef;
    flag.current = true;
    try {
      input.paintSelection(range);
    } finally {
      flag.current = false;
    }
  };
  const hasUncommittedDraft = (input: LineSelectionGesturesInput) =>
    Boolean(input.selectionRef.current && input.commentTextRef.current.trim() && !input.editingDraftIdRef.current);
  const apply = (input: LineSelectionGesturesInput, range: SelectedLineRange) => {
    input.applySelection(range);
    if (!input.editingDraftIdRef.current) input.setCommentText("");
  };
  const cancelDrag = () => {
    if (drag?.range) {
      read().onContentDragChange?.(false);
      paint(read().selectionRef.current);
    }
    drag = null;
    highlighted = null;
    dragged = false;
  };

  return {
    cancelDrag,
    handleContentPointerDown(event: Pointer) {
      if (event.pointerType !== "mouse" || event.button !== 0) return;
      cancelDrag();
      if (!read().enableComments || !event.hit || event.hit.numberColumn) return;
      drag = { pointerId: event.pointerId, anchor: event.hit, range: null };
    },
    handleContentPointerMove(pointerId: number, hit: DiffLineHit | null) {
      const input = read();
      if (!input.enableComments || !drag || pointerId !== drag.pointerId || !hit) return;
      const anchor = drag.anchor;
      if (!drag.range) {
        if (hit.lineNumber === anchor.lineNumber) return;
        dragged = true;
        input.onContentDragChange?.(true);
        input.clearTextSelection?.();
      }
      const start = Math.min(anchor.lineNumber, hit.lineNumber);
      const end = Math.max(anchor.lineNumber, hit.lineNumber);
      if (drag.range?.start === start && drag.range.end === end) return;
      drag.range = { start, end, side: anchor.side };
      highlighted = drag.range;
      paint(drag.range);
    },
    handleContentPointerUp(pointerId: number) {
      if (!drag || pointerId !== drag.pointerId) return;
      const range = highlighted;
      const engaged = drag.range !== null;
      drag = null;
      highlighted = null;
      if (!engaged) return;
      const input = read();
      input.onContentDragChange?.(false);
      if (!range) return;
      if (!input.enableComments || hasUncommittedDraft(input)) {
        paint(input.selectionRef.current);
        return;
      }
      apply(input, range);
    },
    handleContentPointerCancel(pointerId: number) {
      if (drag?.pointerId === pointerId) cancelDrag();
    },
    handleGutterUtilityClick(range: SelectedLineRange) {
      const input = read();
      if (!input.enableComments || hasUncommittedDraft(input)) return;
      const selected = highlighted;
      highlighted = null;
      const within = selected && range.start >= selected.start && range.end <= selected.end
        && (range.side == null || range.side === selected.side);
      apply(input, within ? selected : range);
    },
    handleLineClick({ button, modifiers, hit, hasTextSelection, word }: LineClick) {
      const input = read();
      const wasDrag = dragged;
      dragged = false;
      if (modifiers[commandModifier] && input.onFindWordRequest) {
        if (!wasDrag && !modifiers.shift && !modifiers.alt && button === 0 && !hit.numberColumn && word) {
          input.onFindWordRequest({ ...word, lineNumber: hit.lineNumber, side: hit.side });
        }
        return;
      }
      if (!input.enableComments || wasDrag || hit.numberColumn || hasTextSelection) return;
      const current = input.selectionRef.current;
      const range: SelectedLineRange = { start: hit.lineNumber, end: hit.lineNumber, side: hit.side };
      if (current?.start === range.start && current.end === range.end && current.side === range.side) {
        if (!input.commentTextRef.current.trim()) {
          input.setSelection(null);
          paint(null);
        }
        return;
      }
      if (!hasUncommittedDraft(input)) apply(input, range);
    },
    handleNumberPointerDown({ pointerType, button, modifiers, hit }: Pointer) {
      const input = read();
      const current = input.selectionRef.current;
      if (!input.enableComments || modifiers.shift || (pointerType === "mouse" && button !== 0)) return;
      if (!current || current.start !== current.end || !current.side || (current.endSide && current.endSide !== current.side)) return;
      if (!hit?.numberColumn || hit.lineNumber !== current.start || hit.side === current.side || input.commentTextRef.current.trim()) return;
      paint(null);
    },
  };
}

export function useLineSelectionGestures(input: LineSelectionGesturesInput) {
  const latest = useRef(input);
  latest.current = input;
  const gestures = useMemo(() => createLineSelectionGestures(
    () => latest.current, platform.os === "macos" ? "platform" : "control",
  ), []);
  useEffect(() => gestures.cancelDrag, [gestures, input.enableComments]);
  return gestures;
}
