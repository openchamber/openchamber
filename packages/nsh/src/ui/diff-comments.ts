import { context } from "nsh";
import type { Accessor } from "nsh";

import type { PierreDiffCommentOverlaysProps } from "./pierre-diff-comment-overlays";
import type { FileDiffMetadata } from "./pierre-diff-viewer.model";
import type { DiffCommentOrigin } from "@/lib/diffCommentOrigin";

export type CommentLines = NonNullable<PierreDiffCommentOverlaysProps["selection"]>;

export type DiffCommentsInput = {
  readonly original: string;
  readonly modified: string;
  readonly fileDiff: FileDiffMetadata | undefined;
  readonly fileName: string | undefined;
  readonly commentLabel: string | undefined;
  readonly commentOrigin: DiffCommentOrigin | undefined;
  readonly language: string;
  readonly isMobile: boolean;
};

export type DiffCommentsState = Pick<
  PierreDiffCommentOverlaysProps,
  "drafts" | "selection" | "editingDraftId" | "commentText" | "review" | "reviewItems" | "reviewField" | "excerptOf"
> & {
  reviewUnavailable: boolean;
  setCommentText: (text: string) => void;
  selectLines: (range: CommentLines) => boolean;
  saveComment: (text: string, range?: CommentLines) => boolean;
  cancelComment: () => void;
  startEdit: PierreDiffCommentOverlaysProps["onEdit"];
  deleteDraft: PierreDiffCommentOverlaysProps["onDelete"];
};

export type DiffCommentsHost = (input: DiffCommentsInput) => Accessor<DiffCommentsState>;

export const DiffCommentsContext = context<DiffCommentsHost | null>(null);
