import { expect, test } from "nsh/test";
import type { RefObject } from "react";

import { createLineSelectionGestures } from "../../../../../src/ported/components/views/pierreDiff/useLineSelectionGestures";
import type { DiffLineHit, SelectedLineRange } from "../../../../../src/ported/components/views/pierreDiff/useLineSelectionGestures";
import type { DiffFindWordRequest } from "@/components/views/pierreDiff/types";

const addition = (lineNumber: number): DiffLineHit => ({ lineNumber, side: "additions", numberColumn: false });
const plain = { control: false, platform: false, shift: false, alt: false, altGraph: false };
const pointer = (lineNumber: number) => ({ pointerId: 1, pointerType: "mouse" as const, button: 0, modifiers: plain, hit: addition(lineNumber) });
const click = (lineNumber: number) => ({ button: 0, modifiers: plain, hit: addition(lineNumber), hasTextSelection: false });

function fixture() {
  const selectionRef: RefObject<SelectedLineRange | null> = { current: null };
  const commentTextRef = { current: "" };
  const editingDraftIdRef: RefObject<string | null> = { current: null };
  const isApplyingSelectionRef = { current: false };
  const applied: SelectedLineRange[] = [];
  const painted: Array<SelectedLineRange | null> = [];
  const searches: DiffFindWordRequest[] = [];
  const dragChanges: boolean[] = [];
  const gestures = createLineSelectionGestures(() => ({
    enableComments: true, selectionRef, commentTextRef, editingDraftIdRef, isApplyingSelectionRef,
    onFindWordRequest: (request) => searches.push(request),
    applySelection: (range) => { applied.push(range); selectionRef.current = range; },
    setSelection: (value) => { selectionRef.current = value; },
    setCommentText: (value) => { commentTextRef.current = value; },
    paintSelection: (range) => { expect(isApplyingSelectionRef.current).toBe(true); painted.push(range); },
    onContentDragChange: (active) => dragChanges.push(active),
  }), "control");
  return { gestures, applied, painted, searches, dragChanges, selectionRef, commentTextRef, editingDraftIdRef };
}

test("commits one mouse range and ignores unrelated pointers and the trailing click", () => {
  const { gestures, applied, painted, dragChanges } = fixture();
  gestures.handleContentPointerDown(pointer(12));
  gestures.handleContentPointerMove(2, addition(4));
  expect(painted).toEqual([]);
  gestures.handleContentPointerMove(1, addition(7));
  gestures.handleContentPointerUp(1);
  gestures.handleLineClick(click(7));
  const range = { start: 7, end: 12, side: "additions" };
  expect(painted).toEqual([range]);
  expect(applied).toEqual([range]);
  expect(dragChanges).toEqual([true, false]);
});

test("cancellation restores the comment range without committing the provisional range", () => {
  const { gestures, applied, painted } = fixture();
  gestures.handleLineClick(click(10));
  gestures.handleContentPointerDown(pointer(12));
  gestures.handleContentPointerMove(1, addition(17));
  gestures.handleContentPointerCancel(1);
  gestures.handleContentPointerUp(1);
  expect(painted.at(-1)).toEqual({ start: 10, end: 10, side: "additions" });
  expect(applied.map(({ start }) => start)).toEqual([10]);
});

test("keeps an unsaved new comment, and keeps existing draft text when its range changes", () => {
  const { gestures, selectionRef, commentTextRef, editingDraftIdRef } = fixture();
  gestures.handleLineClick(click(4));
  commentTextRef.current = "Draft note";
  gestures.handleLineClick(click(8));
  expect(selectionRef.current?.start).toBe(4);
  gestures.handleGutterUtilityClick({ start: 9, end: 9, side: "additions" });
  expect(selectionRef.current?.start).toBe(4);
  editingDraftIdRef.current = "existing";
  gestures.handleGutterUtilityClick({ start: 9, end: 10, side: "deletions" });
  expect(selectionRef.current).toEqual({ start: 9, end: 10, side: "deletions" });
  expect(commentTextRef.current).toBe("Draft note");
});

test("primary modifier searches for exactly the resolved word and offset without opening a comment", () => {
  const { gestures, searches, applied } = fixture();
  const event = { ...click(6), modifiers: { ...plain, control: true }, word: { word: "expected", spanStart: 3 } };
  gestures.handleLineClick({ ...event, modifiers: { ...event.modifiers, shift: true } });
  gestures.handleLineClick(event);
  expect(searches).toEqual([{ word: "expected", spanStart: 3, lineNumber: 6, side: "additions" }]);
  expect(applied).toEqual([]);
});

test("clears native painting before toggling the same line number on the other side", () => {
  const { gestures, painted, selectionRef } = fixture();
  gestures.handleLineClick(click(10));
  gestures.handleNumberPointerDown({ ...pointer(10), hit: { lineNumber: 10, side: "deletions", numberColumn: true } });
  expect(painted).toEqual([null]);
  expect(selectionRef.current?.side).toBe("additions");
});
