import type { InlineCommentDraft } from "@/stores/useInlineCommentDraftStore";
import type { BlockWidgetDef } from "./code-mirror-editor/code-mirror-editor";
import { InlineCommentCard } from "./inline-comment-card";
import { InlineCommentInput } from "./inline-comment-input";

type LineRange = {
  start: number;
  end: number;
  side?: "additions" | "deletions";
};

export type CodeMirrorCommentWidgetsOptions = {
  drafts: InlineCommentDraft[];
  editingDraftId: string | null;
  commentText: string;
  onTextChange: (text: string) => void;
  selection: LineRange | null;
  isDragging: boolean;
  fileLabel: string;
  newWidgetId: string;
  mapDraftToRange: (draft: InlineCommentDraft) => LineRange;
  onSave: (text: string, range?: LineRange) => boolean;
  onCancel: () => void;
  onEdit: (draft: InlineCommentDraft) => void;
  onDelete: (draft: InlineCommentDraft) => void;
  cardHeight?: number;
  inputHeight?: number;
};

/**
 * Each comment input gets the `onCommentFocus` the code mirror editor hands its block widget,
 * so while the field is focused the editor keeps it above the phone keyboard
 * (createFileKeyboardReveal), as React's useFileMobileKeyboard does for the focused comment.
 */
export const COMMENT_CARD_WIDGET_HEIGHT = 72;
export const COMMENT_INPUT_WIDGET_HEIGHT = 136;

export function buildCodeMirrorCommentWidgets(options: CodeMirrorCommentWidgetsOptions): BlockWidgetDef[] {
  const {
    drafts,
    editingDraftId,
    commentText,
    onTextChange,
    selection,
    isDragging,
    fileLabel,
    newWidgetId,
    mapDraftToRange,
    onSave,
    onCancel,
    onEdit,
    onDelete,
  } = options;
  const cardHeight = options.cardHeight ?? COMMENT_CARD_WIDGET_HEIGHT;
  const inputHeight = options.inputHeight ?? COMMENT_INPUT_WIDGET_HEIGHT;

  const widgets: BlockWidgetDef[] = [];

  for (const draft of drafts) {
    const draftRange = mapDraftToRange(draft);
    if (draft.id === editingDraftId) {
      widgets.push({
        afterLine: draftRange.end,
        id: `edit-${draft.id}`,
        height: inputHeight,
        content: (onCommentFocus) => (
          <InlineCommentInput
            testID={`edit-${draft.id}`}
            onCommentFocus={onCommentFocus}
            initialText={commentText}
            onTextChange={onTextChange}
            fileLabel={fileLabel}
            lineRange={draftRange}
            isEditing
            onSave={onSave}
            onCancel={onCancel}
          />
        ),
      });
      continue;
    }

    widgets.push({
      afterLine: draftRange.end,
      id: `card-${draft.id}`,
      height: cardHeight,
      content: () => (
        <InlineCommentCard
          testID={`card-${draft.id}`}
          draft={draft}
          onEdit={() => onEdit(draft)}
          onDelete={() => onDelete(draft)}
        />
      ),
    });
  }

  if (selection && !editingDraftId && !isDragging) {
    const normalizedSelection = {
      ...selection,
      start: Math.min(selection.start, selection.end),
      end: Math.max(selection.start, selection.end),
    };

    widgets.push({
      afterLine: normalizedSelection.end,
      id: newWidgetId,
      height: inputHeight,
      lineRange: normalizedSelection,
      content: (onCommentFocus, lineRange) => (
        <InlineCommentInput
          testID={newWidgetId}
          onCommentFocus={onCommentFocus}
          initialText={commentText}
          onTextChange={onTextChange}
          fileLabel={fileLabel}
          lineRange={lineRange()}
          isEditing={false}
          onSave={onSave}
          onCancel={onCancel}
        />
      ),
    });
  }

  return widgets;
}
