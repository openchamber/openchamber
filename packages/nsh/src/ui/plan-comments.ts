import { computed, effect, signal, untracked } from "nsh";

import { t } from "../lib/i18n";
import { buildCodeMirrorCommentWidgets } from "./code-mirror-comment-widgets";
import type { InlineCommentsHost } from "./inline-comments";

type LineRange = { start: number; end: number };

const textOf = (content: string, range: LineRange) => content.split("\n").slice(Math.max(1, range.start) - 1, range.end).join("\n");

export function PlanComments(host: InlineCommentsHost, plan: { content: () => string; path: () => string | null }) {
  const selection = signal<LineRange | null>(null);
  const controller = host<LineRange>({
    source: "plan",
    get fileLabel() { return plan.path() ?? t("planView.file.defaultName"); },
    language: "markdown",
    getCodeForRange: (range) => textOf(untracked(plan.content), range),
    toStoreRange: (range) => ({ startLine: range.start, endLine: range.end }),
    fromDraftRange: (draft) => ({ start: draft.startLine, end: draft.endLine }),
  });

  effect(() => {
    plan.content();
    untracked(() => {
      selection.set(null);
      controller.reset();
    });
  });
  effect(() => {
    const range = selection();
    untracked(() => controller.setSelection(range));
  });

  const cancel = () => {
    selection.set(null);
    controller.cancel();
  };
  const widgets = computed(() => buildCodeMirrorCommentWidgets({
    drafts: controller.drafts,
    editingDraftId: controller.editingDraftId,
    commentText: controller.commentText,
    onTextChange: (text) => controller.setCommentText(text),
    selection: selection(),
    isDragging: false,
    fileLabel: t("planView.file.defaultName"),
    newWidgetId: "plan-new-comment-input",
    mapDraftToRange: (draft) => ({ start: draft.startLine, end: draft.endLine }),
    onSave: (text, range) => {
      const saved = controller.saveComment(text, range ?? untracked(selection) ?? undefined);
      if (saved) selection.set(null);
      return saved;
    },
    onCancel: cancel,
    onEdit: (draft) => {
      controller.startEdit(draft);
      selection.set({ start: draft.startLine, end: draft.endLine });
    },
    onDelete: (draft) => controller.deleteDraft(draft),
  }));

  const pressLine = (line: number) => {
    const current = untracked(selection);
    if (current?.start === line && current.end === line) cancel();
    else selection.set({ start: line, end: line });
  };

  return { selection: () => selection(), widgets, pressLine };
}
