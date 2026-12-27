import { untracked } from "nsh";

import { useInlineCommentController, WalkthroughCommentFileContext } from "@/components/comments/useInlineCommentController";
import { useEffectiveDirectory } from "@/hooks/useEffectiveDirectory";

import { memo } from "../../state/bind";
import { provide, useHook } from "../../state/hooks/use-hook";
import type { CommentDirectoryHost, InlineComments, InlineCommentsHost, InlineCommentsOptions } from "../../ui/inline-comments";
import { WalkthroughFileKeyContext } from "../../ui/walkthrough-comment-file";

export const commentDirectoryHost: CommentDirectoryHost = () => useHook(() => useEffectiveDirectory() ?? null);

export const inlineCommentsHost: InlineCommentsHost = <TRange extends { start: number; end: number }>(
  options: InlineCommentsOptions<TRange>,
): InlineComments<TRange> => {
  const fileKey = WalkthroughFileKeyContext();
  const controller = useHook(() => useInlineCommentController<TRange>({
    source: options.source,
    fileLabel: options.fileLabel,
    language: options.language,
    origin: options.origin,
    contentVersion: options.contentVersion,
    getCodeForRange: options.getCodeForRange,
    toStoreRange: options.toStoreRange,
    fromDraftRange: options.fromDraftRange,
    lineSource: options.lineSource,
    onSelectionMoved: options.onSelectionMoved,
  }), [provide(WalkthroughCommentFileContext, fileKey)]);
  const drafts = memo(() => controller().drafts);
  const selection = memo(() => controller().selection);
  const commentText = memo(() => controller().commentText);
  const editingDraftId = memo(() => controller().editingDraftId);
  const now = () => untracked(controller);
  return {
    get drafts() { return drafts(); },
    get selection() { return selection(); },
    get commentText() { return commentText(); },
    get editingDraftId() { return editingDraftId(); },
    setSelection: (range) => now().setSelection(range),
    setCommentText: (text) => now().setCommentText(text),
    saveComment: (text, range) => now().saveComment(text, range),
    cancel: () => now().cancel(),
    reset: () => now().reset(),
    startEdit: (draft) => now().startEdit(draft),
    deleteDraft: (draft) => now().deleteDraft(draft),
  };
};
