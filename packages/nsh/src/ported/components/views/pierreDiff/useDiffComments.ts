import { useCallback, useMemo } from "react";

import type { ReviewLineItem } from "@/components/comments/PierreDiffCommentUtils";
import { useInlineCommentController } from "@/components/comments/useInlineCommentController";
import { isWholeFileComment } from "@/components/comments/wholeFileComment";
import { useChangeRequestReviewContext } from "@/components/review/useChangeRequestReview";
import { extractSelectedCode } from "@/components/views/pierreDiff/diffSelection";
import { textLineSource } from "@/lib/commentAnchor";
import { diffLineSource } from "@/lib/diff/selectedDiffLines";

import type { CommentLines, DiffCommentsInput, DiffCommentsState } from "../../../../ui/diff-comments";

export function useDiffComments(input: DiffCommentsInput): DiffCommentsState {
  const { original, modified, fileDiff, fileName, commentLabel, commentOrigin, language, isMobile } = input;
  const lineSources = useMemo(() => (fileDiff
    ? { additions: diffLineSource(fileDiff, "additions"), deletions: diffLineSource(fileDiff, "deletions") }
    : { additions: modified ? textLineSource(modified) : null, deletions: original ? textLineSource(original) : null }
  ), [fileDiff, modified, original]);
  const controller = useInlineCommentController<CommentLines>({
    source: "diff",
    fileLabel: commentLabel || fileName || "unknown",
    origin: commentOrigin,
    language,
    getCodeForRange: (range) => extractSelectedCode(original, modified, fileDiff, range),
    toStoreRange: (range) => ({
      startLine: range.start,
      endLine: range.end,
      side: range.side === "deletions" ? "original" : "modified",
    }),
    fromDraftRange: (draft) => ({
      start: draft.startLine,
      end: draft.endLine,
      side: draft.side === "original" ? "deletions" : "additions",
    }),
    lineSource: (range) => lineSources[range.side === "deletions" ? "deletions" : "additions"],
    contentVersion: lineSources,
  });
  const { drafts: allDrafts, selection, setSelection, commentText, setCommentText, editingDraftId, saveComment, cancel } = controller;
  const drafts = useMemo(() => allDrafts.filter((draft) => !isWholeFileComment(draft)), [allDrafts]);

  const review = useChangeRequestReviewContext();
  const reviewItems = useMemo<ReviewLineItem[]>(() => {
    if (!review?.state || !fileName) return [];
    const onLine = <T extends { path: string; line: number | null }>(entry: T): entry is T & { line: number } => (
      entry.path === fileName && entry.line !== null
    );
    return [
      ...review.state.threads.filter(onLine).map((thread): ReviewLineItem => ({
        id: `thread-${thread.id}`, kind: "thread", thread, lineNumber: thread.line, side: thread.side === "old" ? "deletions" : "additions",
      })),
      ...(review.state.draft?.comments ?? []).filter(onLine).map((comment): ReviewLineItem => ({
        id: `draft-${comment.id}`, kind: "draft", comment, lineNumber: comment.line, side: comment.side === "old" ? "deletions" : "additions",
      })),
    ];
  }, [fileName, review?.state]);
  const excerptOf = useCallback((item: ReviewLineItem) => {
    if (item.side === "deletions") return null;
    const entry = item.kind === "draft" ? item.comment : item.thread;
    const start = entry.startLine ?? item.lineNumber;
    return {
      startLine: start,
      lines: extractSelectedCode(original, modified, fileDiff, { start, end: item.lineNumber, side: "additions" }).split("\n"),
    };
  }, [fileDiff, modified, original]);
  const reviewField = useMemo(() => {
    if (!review?.canWrite || !fileName) return undefined;
    return {
      add: async (text: string, range?: CommentLines) => {
        const target = range ?? selection;
        if (!target) return false;
        const start = Math.min(target.start, target.end);
        const end = Math.max(target.start, target.end);
        const added = await review.addComment({
          path: fileName,
          side: target.side === "deletions" ? "old" : "new",
          line: end,
          startLine: start < end ? start : undefined,
        }, text);
        if (added) cancel();
        return added;
      },
      suggestionCode: selection?.side === "deletions" ? undefined : () => (
        selection ? extractSelectedCode(original, modified, fileDiff, selection) : ""
      ),
    };
  }, [cancel, fileDiff, fileName, modified, original, review, selection]);

  const selectLines = (range: CommentLines): boolean => {
    if (selection && commentText.trim() && !editingDraftId) return false;
    const extended = isMobile && selection && selection.side === range.side;
    setSelection(extended
      ? { ...range, start: Math.min(selection.start, range.start), end: Math.max(selection.end, range.end) }
      : range);
    if (!editingDraftId) setCommentText("");
    return true;
  };

  return {
    drafts,
    selection,
    editingDraftId,
    commentText,
    review,
    reviewUnavailable: review?.readFailed === true && !review.state,
    reviewItems,
    reviewField,
    excerptOf,
    setCommentText,
    selectLines,
    saveComment: (text, range) => saveComment(text, range ?? selection ?? undefined),
    cancelComment: cancel,
    startEdit: controller.startEdit,
    deleteDraft: controller.deleteDraft,
  };
}
