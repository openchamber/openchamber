import { context } from "nsh";

import type { useInlineCommentController } from "@/components/comments/useInlineCommentController";

type LineRange = { start: number; end: number };

export type InlineCommentsOptions<TRange extends LineRange> = Parameters<typeof useInlineCommentController<TRange>>[0];

export type InlineComments<TRange extends LineRange> = Pick<
  ReturnType<typeof useInlineCommentController<TRange>>,
  "drafts" | "selection" | "commentText" | "editingDraftId" | "saveComment" | "cancel" | "reset" | "startEdit" | "deleteDraft"
> & {
  setSelection: (range: TRange | null) => void;
  setCommentText: (text: string) => void;
};

export type InlineCommentsHost = <TRange extends LineRange>(options: InlineCommentsOptions<TRange>) => InlineComments<TRange>;

export const InlineCommentsContext = context<InlineCommentsHost | null>(null);

export type CommentDirectoryHost = () => () => string | null;

export const CommentDirectoryContext = context<CommentDirectoryHost | null>(null);
