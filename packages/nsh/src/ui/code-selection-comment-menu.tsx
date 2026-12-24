import { cleanup, computed, effect, signal, View } from "nsh";

import type { InlineCommentDraftTarget } from "@/stores/useInlineCommentDraftStore";

import { t } from "../lib/i18n";
import { InlineCommentInput } from "./inline-comment-input";
import { SelectionCommentPopup } from "./selection-comment-popup";
import { toast } from "./toast";

export type CodeSelectionRect = { left: number; top: number; width: number; height: number };

export type CodeSelectionShown = {
  filePath: string;
  quote: { code: string; startLine: number; endLine: number };
  anchor: { x: number; y: number } | null;
  commentMode: boolean;
  highlightRects: readonly CodeSelectionRect[] | null;
};

export type CodeSelectionCommentSource = {
  attach: (filePath: string | null, notify: () => void) => () => void;
  getSnapshot: () => CodeSelectionShown | null;
  setHasCommentText: (hasText: boolean) => void;
  openComment: () => void;
  hide: () => void;
};

export type FileQuoteDraft = {
  source: "file-quote";
  fileLabel: string;
  startLine: number;
  endLine: number;
  code: string;
  language: string;
  text: string;
};

export type CodeSelectionDrafts = {
  target: () => InlineCommentDraftTarget | null;
  add: (target: InlineCommentDraftTarget, draft: FileQuoteDraft) => string | null;
};

export type CodeSelectionCommentMenuProps = {
  comments: CodeSelectionCommentSource;
  filePath: string | null;
  drafts?: CodeSelectionDrafts;
  isMobile?: boolean;
  onFocusChatInput?: () => void;
  testID?: string;
};

export function CodeSelectionCommentMenu(props: CodeSelectionCommentMenuProps) {
  const shown = signal<CodeSelectionShown | null>(null);
  effect(() => {
    const comments = props.comments;
    const detach = comments.attach(props.filePath, () => shown.set(comments.getSnapshot()));
    shown.set(comments.getSnapshot());
    cleanup(detach);
  });

  const saveComment = (text: string): boolean => {
    const current = shown();
    if (!current) return true;
    const target = props.drafts?.target() ?? null;
    if (!target || !props.drafts) {
      toast.error(t("inlineComment.toast.selectSessionToSave"));
      return false;
    }
    const draftId = props.drafts.add(target, {
      source: "file-quote",
      fileLabel: current.filePath,
      startLine: current.quote.startLine,
      endLine: current.quote.endLine,
      code: current.quote.code,
      language: "",
      text: text.trim(),
    });
    if (!draftId) {
      toast.error(t("inlineComment.toast.noRoom"));
      return false;
    }
    props.comments.hide();
    props.onFocusChatInput?.();
    return true;
  };

  const visible = () => {
    const current = shown();
    return current && (current.commentMode || current.anchor || props.isMobile) ? current : null;
  };
  const commentMode = computed(() => shown()?.commentMode === true);
  const highlight = (current: CodeSelectionShown) => {
    const rects = current.commentMode ? current.highlightRects ?? [] : [];
    return rects.length > 0 ? (
      <View testID={props.testID ? `${props.testID}-highlight` : undefined} class="pointer-events-none absolute inset-0 z-40">
        {rects.map((rect) => (
          <View class="absolute bg-interactive-selection/35" style={{ left: rect.left, top: rect.top, width: rect.width, height: rect.height }} />
        ))}
      </View>
    ) : null;
  };

  return (
    <If when={visible()}>
      {(current) => (
        <SelectionCommentPopup
          testID={props.testID}
          anchor={current().anchor ?? { x: 0, y: 0 }}
          commentMode={commentMode()}
          commentInput={(
            <InlineCommentInput
              testID={props.testID ? `${props.testID}-field` : undefined}
              fileLabel={current().filePath}
              lineRange={{ start: current().quote.startLine, end: current().quote.endLine }}
              onTextChange={(text: string) => props.comments.setHasCommentText(text.trim().length > 0)}
              onSave={saveComment}
              onCancel={() => props.comments.hide()}
              floating
            />
          )}
          highlightOverlay={highlight(current())}
          onComment={() => props.comments.openComment()}
        />
      )}
    </If>
  );
}
