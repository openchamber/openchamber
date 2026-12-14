import { View } from "nsh";
import type { JSX } from "nsh";

import { toPierreAnnotationId } from "@/components/comments/PierreDiffCommentUtils";
import type { PierreAnnotationData, ReviewLineItem } from "@/components/comments/PierreDiffCommentUtils";
import type { InlineCommentInputProps } from "@/components/comments/InlineCommentInput";
import type { ChangeRequestReview } from "@/components/review/useChangeRequestReview";
import type { ReviewCommentExcerpt } from "@/lib/api/types";
import type { InlineCommentDraft } from "@/stores/useInlineCommentDraftStore";

import { InlineCommentCard } from "./inline-comment-card";
import { InlineCommentInput } from "./inline-comment-input";
import { ReviewDraftCard, ReviewThreadCard } from "./review-cards";

export type PierreAnnotationTarget = {
  width?: number;
  remainingWidth?: number;
};

type SelectedLineRange = Extract<PierreAnnotationData, { type: "new" }>["selection"];

export interface PierreDiffCommentOverlaysProps {
  drafts: InlineCommentDraft[];
  selection: SelectedLineRange | null;
  editingDraftId: string | null;
  commentText: string;
  onTextChange: (text: string) => void;
  fileLabel: string;
  onSave: (text: string, range?: SelectedLineRange) => boolean;
  onCancel: () => void;
  onEdit: (draft: InlineCommentDraft) => void;
  onDelete: (draft: InlineCommentDraft) => void;
  review: ChangeRequestReview | null;
  reviewItems: readonly ReviewLineItem[];
  reviewField: InlineCommentInputProps["review"];
  excerptOf: (item: ReviewLineItem) => ReviewCommentExcerpt | null;
  annotationTarget?: PierreAnnotationTarget & { id: string };
  fallbackMaxWidth?: number;
  selectedLineColor?: string;
  isMobile?: boolean;
  autoFocus?: boolean;
  testID?: string;
}

function targetWidth({ width, remainingWidth }: PierreAnnotationTarget, fallback: number | undefined) {
  const candidates = [width, remainingWidth].filter((value): value is number => value !== undefined && Number.isFinite(value) && value > 0);
  const available = candidates.length ? Math.min(...candidates) : fallback;
  return available && available > 0 ? Math.max(200, Math.floor(available)) : undefined;
}

export function PierreDiffCommentOverlays(props: PierreDiffCommentOverlaysProps) {
  const idOf = (id: string) => props.testID ? `${props.testID}-${id}` : undefined;
  const place = (id: string, content: (width: number | undefined) => JSX.Element) => {
    const target = props.annotationTarget;
    return target?.id === id ? content(targetWidth(target, props.fallbackMaxWidth)) : null;
  };

  return (
    <>
      {props.drafts.map((draft) => {
        const editing = () => draft.id === props.editingDraftId;
        const annotation = toPierreAnnotationId({ type: "saved", draft });
        return () => place(annotation, (maxWidth) => editing() ? (
          <InlineCommentInput
            testID={idOf(annotation)}
            initialText={props.commentText}
            onTextChange={props.onTextChange}
            fileLabel={props.fileLabel}
            lineRange={{ start: draft.startLine, end: draft.endLine, side: draft.side === "original" ? "deletions" : "additions" }}
            isEditing
            isMobile={props.isMobile}
            enterSubmits={!props.isMobile}
            autoFocus={props.autoFocus}
            onSave={props.onSave}
            onCancel={props.onCancel}
            maxWidth={maxWidth}
            bandColor={props.selectedLineColor}
          />
        ) : (
          <InlineCommentCard
            testID={idOf(annotation)}
            draft={draft}
            onEdit={() => props.onEdit(draft)}
            onDelete={() => props.onDelete(draft)}
            maxWidth={maxWidth}
            forAgent={props.review !== null}
          />
        ));
      })}
      {(() => {
        const selection = props.selection;
        if (!selection || props.editingDraftId) return null;
        const id = toPierreAnnotationId({ type: "new", selection });
        return place(id, (maxWidth) => (
          <InlineCommentInput
            testID={idOf(id)}
            initialText={props.commentText}
            onTextChange={props.onTextChange}
            fileLabel={props.fileLabel}
            lineRange={selection}
            isEditing={false}
            isMobile={props.isMobile}
            enterSubmits={!props.isMobile}
            autoFocus={props.autoFocus}
            onSave={props.onSave}
            onCancel={props.onCancel}
            maxWidth={maxWidth}
            bandColor={props.selectedLineColor}
            review={props.reviewField}
          />
        ));
      })()}
      {props.review ? props.reviewItems.map((item) => {
        const id = toPierreAnnotationId({ type: "review", id: item.id });
        return () => {
          const review = props.review;
          if (!review) return null;
          return place(id, (maxWidth) => (
            <View testID={idOf(id)} class="px-3 py-1.5">
              {item.kind === "draft" ? (
                <ReviewDraftCard comment={item.comment} review={review} excerpt={props.excerptOf(item)} fileLabel={props.fileLabel} maxWidth={maxWidth} />
              ) : (
                <ReviewThreadCard thread={item.thread} review={review} excerpt={props.excerptOf(item)} maxWidth={maxWidth} />
              )}
            </View>
          ));
        };
      }) : null}
    </>
  );
}
