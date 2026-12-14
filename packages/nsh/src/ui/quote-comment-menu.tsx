import { signal } from "nsh";

import type { InlineCommentDraft, InlineCommentDraftTarget } from "@/stores/useInlineCommentDraftStore";

import { t } from "../lib/i18n";
import { InlineCommentInput } from "./inline-comment-input";
import { SelectionCommentPopup } from "./selection-comment-popup";
import { toast } from "./toast";

export type QuoteCommentDraft = Omit<InlineCommentDraft, "id" | "createdAt" | "sessionKey">;

export type QuoteCommentMenuProps = {
  anchor: { x: number; y: number };
  quote: string;
  fileLabel: string;
  onOpen?: () => void;
  onClose: () => void;
  onDirtyChange?: (dirty: boolean) => void;
  draftTarget?: InlineCommentDraftTarget | null;
  addDraft?: (target: InlineCommentDraftTarget, draft: QuoteCommentDraft) => string | null;
  focusChatInput?: () => void;
  testID?: string;
};

export function QuoteCommentMenu(props: QuoteCommentMenuProps) {
  const commentMode = signal(false);
  let hasCommentText = false;

  const setDirty = (dirty: boolean) => {
    if (hasCommentText === dirty) return;
    hasCommentText = dirty;
    props.onDirtyChange?.(dirty);
  };

  const close = () => {
    setDirty(false);
    props.onClose();
  };

  const save = (text: string) => {
    const target = props.draftTarget ?? null;
    const addDraft = props.addDraft;
    if (target && addDraft) {
      const added = addDraft(target, {
        source: "file-quote",
        fileLabel: props.fileLabel,
        startLine: 0,
        endLine: 0,
        code: props.quote,
        language: "",
        text: text.trim(),
      });
      if (!added) {
        toast.error(t("inlineComment.toast.noRoom"));
        return false;
      }
      queueMicrotask(() => props.focusChatInput?.());
    }
    close();
    return true;
  };

  return (
    <SelectionCommentPopup
      testID={props.testID}
      anchor={props.anchor}
      commentMode={commentMode()}
      onPressOutside={() => {
        if (hasCommentText) return;
        close();
      }}
      commentInput={
        <InlineCommentInput
          testID={props.testID ? `${props.testID}-input` : undefined}
          initialText=""
          onTextChange={(text: string) => setDirty(text.trim().length > 0)}
          fileLabel={props.fileLabel}
          onSave={save}
          onCancel={close}
          floating
        />
      }
      onComment={() => {
        commentMode.set(true);
        props.onOpen?.();
      }}
    />
  );
}
