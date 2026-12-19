import { WalkthroughCommentFileContext } from "@/components/comments/useInlineCommentController";
import { ChangeRequestReviewContext } from "@/components/review/useChangeRequestReview";

import { useDiffComments } from "../../ported/components/views/pierreDiff/useDiffComments";
import { provide, useHook } from "../../state/hooks/use-hook";
import { ChangeReviewContext } from "../../ui/change-review";
import type { DiffCommentsHost } from "../../ui/diff-comments";
import { WalkthroughFileKeyContext } from "../../ui/walkthrough-comment-file";

export const diffCommentsHost: DiffCommentsHost = (input) => {
  const review = ChangeReviewContext();
  const fileKey = WalkthroughFileKeyContext();
  return useHook(() => useDiffComments(input), [provide(ChangeRequestReviewContext, review), provide(WalkthroughCommentFileContext, fileKey)]);
};
