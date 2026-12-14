import { useCallback, useLayoutEffect, useMemo, useRef } from "react";
import type { RefObject } from "react";
import type { JSX, ViewRef } from "nsh";
import type { DiffAnnotation, DiffSide } from "nsh/base";
import type { PierreDiffViewerProps } from "@/components/views/pierreDiff/types";

type CommentSide = "deletions" | "additions";
type Selection = { start: number; end: number; side?: CommentSide };
type FocusOwner = {
  activeField: () => ViewRef | null;
  hasFocusOutside: () => boolean;
  isAttached: (field: ViewRef) => boolean;
};

export function createAnnotationFocus(owner: FocusOwner) {
  let held: ViewRef | null = null;
  return {
    holdTypingField() {
      held = owner.activeField();
    },
    returnTypingField() {
      if (!held) return;
      if (!owner.isAttached(held) || owner.activeField() || owner.hasFocusOutside()) {
        held = null;
        return;
      }
      held.focus();
      if (owner.activeField()) held = null;
    },
    releaseTypingField(target: ViewRef | null) {
      if (target !== held) held = null;
    },
  };
}

type AnnotationRendererInput = {
  focusOwner: FocusOwner;
  requestTrailingExpansionRef: RefObject<() => void>;
  renderTrailingExpansion: (expand: () => void) => JSX.Element;
  renderHunkAction: (index: number) => JSX.Element;
  renderComment: (id: string) => JSX.Element;
};

export function useAnnotationRenderer(input: AnnotationRendererInput) {
  const latest = useRef(input);
  latest.current = input;
  const focus = useMemo(() => createAnnotationFocus({
    activeField: () => latest.current.focusOwner.activeField(),
    hasFocusOutside: () => latest.current.focusOwner.hasFocusOutside(),
    isAttached: (field) => latest.current.focusOwner.isAttached(field),
  }), []);

  const renderAnnotation = useCallback(({ id }: DiffAnnotation) => {
    const current = latest.current;
    if (id === "trailing-expand") {
      return current.renderTrailingExpansion(() => current.requestTrailingExpansionRef.current());
    }
    if (id.startsWith("hunk-action-")) {
      return current.renderHunkAction(Number(id.slice("hunk-action-".length)));
    }
    return current.renderComment(id);
  }, []);
  return { ...focus, renderAnnotation };
}

type LineAnnotationsInput = {
  enableComments: boolean;
  fileDrafts: readonly { id: string; endLine: number; side: string }[];
  editingDraftId: string | null;
  reviewItems: readonly { id: string; lineNumber: number; side: CommentSide }[];
  hunkAnchors: readonly { index: number; lineNumber: number; side: CommentSide }[];
  expandOnDemand: boolean;
  fileDiff: PierreDiffViewerProps["fileDiff"];
  selection: Selection | null;
};

function annotation(id: string, lineNumber: number, side: CommentSide): DiffAnnotation {
  const nativeSide: DiffSide = side === "deletions" ? "old" : "new";
  return { id, side: nativeSide, line: Math.max(0, Math.floor(lineNumber) - 1) };
}

function trailingAnnotation(fileDiff: LineAnnotationsInput["fileDiff"]): DiffAnnotation | null {
  if (!fileDiff || fileDiff.type === "new" || fileDiff.type === "deleted") return null;
  const hunk = fileDiff.hunks.at(-1);
  const last = hunk?.hunkContent.at(-1);
  if (!hunk || last?.type !== "context" || last.lines < 3 || hunk.noEOFCRAdditions || hunk.noEOFCRDeletions) return null;
  return annotation("trailing-expand", hunk.deletionStart + hunk.deletionCount - 1, "deletions");
}

export function useLineAnnotations({
  enableComments, fileDrafts, editingDraftId, reviewItems, hunkAnchors, expandOnDemand, fileDiff, selection,
}: LineAnnotationsInput) {
  const lineAnnotations = useMemo(() => {
    const result: DiffAnnotation[] = [];
    if (enableComments) {
      for (const draft of fileDrafts) {
        if (!Number.isFinite(draft.endLine)) continue;
        result.push(annotation(`draft-${draft.id}`, draft.endLine, draft.side === "original" ? "deletions" : "additions"));
      }
      for (const item of reviewItems) result.push(annotation(`review-${item.id}`, item.lineNumber, item.side));
    }
    for (const anchor of hunkAnchors) result.push(annotation(`hunk-action-${anchor.index}`, anchor.lineNumber, anchor.side));
    const trailing = expandOnDemand ? trailingAnnotation(fileDiff) : null;
    if (trailing) result.push(trailing);
    if (enableComments && selection && !editingDraftId) {
      const side = selection.side ?? "additions";
      const start = Math.min(selection.start, selection.end);
      const end = Math.max(selection.start, selection.end);
      result.push(annotation(`new-comment-${side}-${start}-${end}`, end, side));
    }
    return result;
  }, [enableComments, fileDrafts, editingDraftId, reviewItems, hunkAnchors, expandOnDemand, fileDiff, selection]);
  const lineAnnotationsRef = useRef(lineAnnotations);
  useLayoutEffect(() => { lineAnnotationsRef.current = lineAnnotations; }, [lineAnnotations]);
  return { lineAnnotations, lineAnnotationsRef };
}
