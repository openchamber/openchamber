import { computed, effect, platform, signal, Text, untracked, View } from "nsh";
import type { JSX } from "nsh";

import { isWholeFileComment, isWholeFileReviewThread } from "@/components/comments/wholeFileComment";
import type { useInlineCommentController } from "@/components/comments/useInlineCommentController";
import type { ChangeRequestReview } from "@/components/review/useChangeRequestReview";
import type { DiffCommentOrigin } from "@/lib/diffCommentOrigin";

import { t } from "../lib/i18n";
import { memo } from "../state/bind";
import { ChangeReviewContext } from "./change-review";
import { InlineCommentCard } from "./inline-comment-card";
import { InlineCommentInput } from "./inline-comment-input";
import { InlineCommentsContext } from "./inline-comments";
import { ReviewDraftCard, ReviewThreadCard } from "./review-cards";
import { toast } from "./toast";

type WholeFileRange = { start: number; end: number };

type ControllerOptions = Pick<Parameters<typeof useInlineCommentController<WholeFileRange>>[0],
  "source" | "fileLabel" | "language" | "origin" | "getCodeForRange" | "toStoreRange" | "fromDraftRange"
>;

type Controller = Pick<ReturnType<typeof useInlineCommentController<WholeFileRange>>,
  "drafts" | "selection" | "commentText" | "editingDraftId" | "saveComment" | "cancel" | "startEdit" | "deleteDraft"
> & {
  setSelection: (range: WholeFileRange | null) => void;
  setCommentText: (text: string) => void;
};

export type WholeFileCommentOptions = {
  fileLabel: string;
  origin?: DiffCommentOrigin;
  source?: "diff" | "file";
  createController?: (options: ControllerOptions) => Controller;
  review?: ChangeRequestReview | null;
  testID?: string;
};

const TOUCH = platform.idiom === "phone" || platform.idiom === "pad";
const WHOLE_FILE_RANGE = { start: 0, end: 0 };

function unattachedController(options: ControllerOptions): Controller {
  const selection = signal<WholeFileRange | null>(null);
  const commentText = signal("");
  return {
    drafts: [],
    get selection() { return selection(); },
    setSelection: (next) => selection.set(next),
    get commentText() { return commentText(); },
    setCommentText: (next) => commentText.set(next),
    editingDraftId: null,
    saveComment: (text) => {
      if (options.fileLabel && text.trim()) toast.error(t("inlineComment.toast.selectSessionToSave"));
      return false;
    },
    cancel: () => {
      selection.set(null);
      commentText.set("");
    },
    startEdit: () => {},
    deleteDraft: () => {},
  };
}

export function useWholeFileComment(options: WholeFileCommentOptions) {
  const shared = ChangeReviewContext();
  const currentReview = () => (options.review === undefined ? shared() : options.review) ?? null;
  const controllerOptions: ControllerOptions = {
    get source() { return options.source ?? "diff"; },
    get fileLabel() { return options.fileLabel; },
    get origin() { return options.origin; },
    language: "",
    getCodeForRange: () => "",
    toStoreRange: () => ({ startLine: 0, endLine: 0 }),
    fromDraftRange: () => WHOLE_FILE_RANGE,
  };
  const createController: (options: ControllerOptions) => Controller = options.createController ?? InlineCommentsContext() ?? unattachedController;
  const controller = createController(controllerOptions);
  const partID = (part: string) => options.testID ? `${options.testID}-${part}` : undefined;
  let currentFile = options.fileLabel;
  effect(() => {
    const file = options.fileLabel;
    if (file === currentFile) return;
    currentFile = file;
    untracked(controller.cancel);
  });
  const toggle = () => {
    if (controller.selection) controller.cancel();
    else controller.setSelection(WHOLE_FILE_RANGE);
  };
  const shown = computed(() => {
    const review = currentReview();
    const fileLabel = options.fileLabel;
    return {
      drafts: controller.drafts.filter((draft) => isWholeFileComment(draft) && draft.id !== controller.editingDraftId),
      reviewDrafts: review?.state?.draft?.comments.filter((comment) => comment.path === fileLabel && comment.line === null) ?? [],
      reviewThreads: review?.state?.threads.filter((thread) => thread.path === fileLabel && isWholeFileReviewThread(thread)) ?? [],
      threadsUnavailable: review?.readFailed === true && !review.state,
    };
  });
  const hasCards = memo(() => {
    const { drafts, reviewDrafts, reviewThreads, threadsUnavailable } = shown();
    return threadsUnavailable || drafts.length + reviewDrafts.length + reviewThreads.length > 0;
  });
  const isOpen = memo(() => controller.selection !== null);
  const cards = (): JSX.Element => {
    const review = currentReview();
    const fileLabel = options.fileLabel;
    const { drafts, reviewDrafts, reviewThreads, threadsUnavailable } = shown();
    return (
      <View testID={partID("cards")} class="gap-2 px-3 py-2">
        {threadsUnavailable ? <Text class="text-[12.5px] leading-[18px] text-muted-foreground">{t("review.threadsUnavailable")}</Text> : null}
        {drafts.map((draft) => (
          <InlineCommentCard
            testID={partID(`draft-${draft.id}`)}
            draft={draft}
            onEdit={() => controller.startEdit(draft)}
            onDelete={() => controller.deleteDraft(draft)}
            forAgent={review !== null}
          />
        ))}
        {review ? reviewDrafts.map((comment) => (
          <ReviewDraftCard testID={partID(`review-draft-${comment.id}`)} comment={comment} review={review} excerpt={null} fileLabel={fileLabel} />
        )) : null}
        {review ? reviewThreads.map((thread) => (
          <ReviewThreadCard testID={partID(`review-thread-${thread.id}`)} thread={thread} review={review} excerpt={null} />
        )) : null}
      </View>
    );
  };
  const editor = (): JSX.Element => {
    const review = currentReview();
    const reviewField = review?.fileComments && review.canWrite && controller.editingDraftId === null ? {
      add: async (text: string) => {
        const path = options.fileLabel;
        const added = await review.addComment({ path }, text);
        if (added && untracked(() => options.fileLabel) === path) controller.cancel();
        return added;
      },
    } : undefined;
    return (
      <View testID={partID("editor")} class="px-3 py-2">
        <InlineCommentInput
          testID={partID("input")}
          initialText={untracked(() => controller.commentText)}
          isMobile={TOUCH}
          enterSubmits={!TOUCH}
          autoFocus
          onTextChange={controller.setCommentText}
          onSave={(text: string) => controller.saveComment(text, WHOLE_FILE_RANGE)}
          onCancel={controller.cancel}
          fileLabel={options.fileLabel}
          isEditing={controller.editingDraftId !== null}
          band={false}
          wholeFile
          review={reviewField}
        />
      </View>
    );
  };
  return {
    toggle,
    get isOpen() { return isOpen(); },
    get cards() { return hasCards() ? cards : null; },
    get editor() { return isOpen() ? editor : null; },
  };
}
