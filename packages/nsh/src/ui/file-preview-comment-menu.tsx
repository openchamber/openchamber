import { effect, signal, View } from "nsh";

import type { useInlineCommentDraftStore } from "@/stores/useInlineCommentDraftStore";

import { t } from "../lib/i18n";
import { InlineCommentInput } from "./inline-comment-input";
import { SelectionCommentPopup } from "./selection-comment-popup";
import { toast } from "./toast";

type AddDraft = ReturnType<typeof useInlineCommentDraftStore.getState>["addDraft"];
export type FileQuoteDraft = Parameters<AddDraft>[1];

export type FilePreviewSelectionRect = { left: number; top: number; width: number; height: number };

export type FilePreviewSelection = {
  text: string;
  anchor: { x: number; y: number };
  rects: readonly FilePreviewSelectionRect[];
};

export type FilePreviewCommentMenuProps = {
  filePath: string;
  fileContent: string;
  selection?: FilePreviewSelection | null;
  addDraft?: (draft: FileQuoteDraft) => string | null;
  clearSelection?: () => void;
  focusChatInput?: () => void;
  isMobile?: boolean;
  testID?: string;
};

export const resolveLineRange = (fileContent: string, fragment: string): { start: number; end: number } | null => {
  const lineAt = (index: number): number => fileContent.slice(0, index).split("\n").length;
  const candidatesFor = (line: string): string[] => {
    const trimmed = line.trim();
    return [trimmed, trimmed.slice(0, 32), trimmed.split(" ").slice(0, 4).join(" ")].filter((candidate) => candidate.length >= 8);
  };
  const locate = (line: string, from: number): number => {
    for (const candidate of candidatesFor(line)) {
      const index = fileContent.indexOf(candidate, from);
      if (index >= 0) return index;
    }
    return -1;
  };
  const exact = fragment.length >= 8 ? fileContent.indexOf(fragment) : -1;
  if (exact >= 0) {
    const start = lineAt(exact);
    return { start, end: start + fragment.split("\n").length - 1 };
  }
  const fragmentLines = fragment.split("\n").map((line) => line.trim()).filter(Boolean);
  if (fragmentLines.length === 0) return null;
  const startIndex = locate(fragmentLines[0], 0);
  if (startIndex < 0) return null;
  const start = lineAt(startIndex);
  if (fragmentLines.length === 1) return { start, end: start };
  const endIndex = locate(fragmentLines[fragmentLines.length - 1], startIndex);
  if (endIndex < 0) return null;
  return { start, end: Math.max(start, lineAt(endIndex)) };
};

const sub = (testID: string | undefined, part: string) => (testID ? `${testID}-${part}` : undefined);

export function FilePreviewCommentMenu(props: FilePreviewCommentMenuProps) {
  const anchor = signal<{ x: number; y: number } | null>(null);
  const selectedText = signal("");
  const commentMode = signal(false);
  const initialCommentText = signal("");
  const highlightRects = signal<readonly FilePreviewSelectionRect[] | null>(null);
  let rects: readonly FilePreviewSelectionRect[] = [];

  const hide = () => {
    anchor.set(null);
    selectedText.set("");
    commentMode.set(false);
    rects = [];
    highlightRects.set(null);
  };

  effect(() => {
    const selection = props.selection;
    if (commentMode()) return;
    const text = selection?.text.trim() ?? "";
    if (!selection || !text) {
      hide();
      return;
    }
    rects = selection.rects;
    selectedText.set(text);
    anchor.set(selection.anchor);
  });

  const openComment = (initialText: string) => {
    if (!selectedText()) return;
    initialCommentText.set(initialText);
    commentMode.set(true);
    highlightRects.set(rects);
    props.clearSelection?.();
  };

  const saveComment = (text: string): boolean => {
    if (!selectedText() || !props.addDraft) {
      hide();
      return true;
    }
    const lineRange = resolveLineRange(props.fileContent, selectedText());
    const draftId = props.addDraft({
      source: "file-quote",
      fileLabel: props.filePath,
      startLine: lineRange?.start ?? 0,
      endLine: lineRange?.end ?? 0,
      code: selectedText(),
      language: "",
      text: text.trim(),
    });
    if (!draftId) {
      toast.error(t("inlineComment.toast.noRoom"));
      return false;
    }
    hide();
    queueMicrotask(() => props.focusChatInput?.());
    return true;
  };

  return () => {
    const point = anchor();
    if (!point) return null;
    const lineRange = commentMode() ? resolveLineRange(props.fileContent, selectedText()) : null;
    const overlay = commentMode() && (highlightRects()?.length ?? 0) > 0 ? (
      <View testID={sub(props.testID, "highlight")} class="pointer-events-none absolute inset-0 z-40">
        {(highlightRects() ?? []).map((rect) => (
          <View class="absolute bg-interactive-selection/40" style={{ left: rect.left, top: rect.top, width: rect.width, height: rect.height }} />
        ))}
      </View>
    ) : null;
    return (
      <SelectionCommentPopup
        testID={props.testID}
        anchor={point}
        commentMode={commentMode()}
        highlightOverlay={overlay}
        onComment={() => openComment("")}
        commentInput={(
          <InlineCommentInput
            testID={sub(props.testID, "input")}
            initialText={initialCommentText()}
            fileLabel={props.filePath}
            lineRange={lineRange ? { start: lineRange.start, end: lineRange.end } : undefined}
            onSave={(text: string) => saveComment(text)}
            onCancel={hide}
            floating
            isMobile={props.isMobile}
          />
        )}
      />
    );
  };
}
