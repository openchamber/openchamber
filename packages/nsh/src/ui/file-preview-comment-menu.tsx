import { effect, signal, untracked, View } from "nsh";
import type { Bounds, JSX, ViewRef } from "nsh";

import { focusChatInput } from "@/components/chat/composer/editor/dom";
import { readComposerDraftTarget } from "@/hooks/useComposerAddress";
import { useInlineCommentDraftStore } from "@/stores/useInlineCommentDraftStore";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { InlineCommentInput } from "./inline-comment-input";
import { CommentDirectoryContext } from "./inline-comments";
import { SelectionHighlight } from "./selection-highlight";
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
  onCommentModeChange?: (open: boolean) => void;
  onPressHeld?: (held: boolean) => void;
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
  let hasCommentText = false;

  const hide = () => {
    anchor.set(null);
    selectedText.set("");
    commentMode.set(false);
    hasCommentText = false;
    rects = [];
    highlightRects.set(null);
    props.onCommentModeChange?.(false);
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
    hasCommentText = initialText.trim().length > 0;
    highlightRects.set(rects);
    props.onCommentModeChange?.(true);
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
        isMobile={props.isMobile}
        onPressHeld={props.onPressHeld}
        onPressOutside={() => {
          if (commentMode() && hasCommentText) return;
          props.clearSelection?.();
          hide();
        }}
        onComment={() => openComment("")}
        commentInput={(
          <InlineCommentInput
            testID={sub(props.testID, "input")}
            initialText={initialCommentText()}
            fileLabel={props.filePath}
            lineRange={lineRange ? { start: lineRange.start, end: lineRange.end } : undefined}
            onTextChange={(text: string) => { hasCommentText = text.trim().length > 0; }}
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

type PreviewSelectionChange = { text: string; dragging: boolean; bounds?: Bounds; pageBounds?: Bounds };

const ANCHOR_GAP = 10;
const LIST_MARKER = /^[ \t]*(?:[•◦▪☐☑]|\d+\.)[ \t]+/;
const SOURCE_LIST_MARKER = /^[\s>]*(?:[-*+]\s+)*\d+[.)]\s+/;
const FENCE = /^[\s>]*(?:(?:[-*+]|\d+[.)])\s+)*(`{3,}|~{3,})(.*)$/;

const plain = (line: string): string => line.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[\\*_~`]/g, "").trim();

const writtenLines = (fileContent: string): string[] => {
  let fence: string | null = null;
  return fileContent.split(/\r?\n/).map((line) => {
    const [, marks, info] = FENCE.exec(line) ?? [];
    if (fence) {
      if (marks?.startsWith(fence) && !info?.trim()) fence = null;
      return plain(line);
    }
    if (marks) {
      fence = marks;
      return "";
    }
    return plain(line.replace(SOURCE_LIST_MARKER, ""));
  });
};

export const withoutListMarkers = (text: string, fileContent: string): string => {
  let written: string[] | null = null;
  return text.split("\n").map((line) => {
    if (!LIST_MARKER.test(line)) return line;
    written ??= writtenLines(fileContent);
    const own = plain(line);
    return written.some((source) => source.includes(own)) ? line : line.replace(LIST_MARKER, "");
  }).join("\n");
};

export function FilePreviewComments(props: { filePath: string; fileContent: string; children?: JSX.Element; testID?: string }) {
  const selection = signal<FilePreviewSelection | null>(null);
  const marked = signal<readonly FilePreviewSelectionRect[] | null>(null);
  const isMobile = select(useUIStore, (state) => state.isMobile);
  const directory = CommentDirectoryContext()?.() ?? (() => null);
  let area: ViewRef | null = null;
  let selected: FilePreviewSelectionRect | null = null;
  let commenting = false;
  let pressHeld = false;

  const observe = ({ text: copied, bounds, pageBounds }: PreviewSelectionChange) => {
    if (commenting || pressHeld) return;
    const text = withoutListMarkers(copied, untracked(() => props.fileContent));
    if (!text.trim() || !pageBounds) {
      selection.set(null);
      return;
    }
    const { origin, size } = pageBounds;
    selected = bounds ? { left: bounds.origin.x, top: bounds.origin.y, width: bounds.size.width, height: bounds.size.height } : null;
    selection.set({ text, anchor: { x: origin.x + size.width / 2, y: origin.y - ANCHOR_GAP }, rects: [] });
  };

  effect(() => {
    void props.filePath;
    untracked(() => { if (!commenting) selection.set(null); });
  });

  const addDraft = (draft: FileQuoteDraft) => {
    const target = readComposerDraftTarget(untracked(directory));
    return target ? useInlineCommentDraftStore.getState().addDraft(target, draft) : null;
  };

  return (
    <View
      ref={(node: ViewRef) => { area = node; }}
      testID={props.testID}
      selectable
      onSelectionChange={observe}
      class="relative min-w-0 selection:bg-interactive-selection"
    >
      {props.children}
      <SelectionHighlight rects={marked()} />
      <FilePreviewCommentMenu
        testID={props.testID ? `${props.testID}-comment` : undefined}
        filePath={props.filePath}
        fileContent={props.fileContent}
        selection={selection()}
        addDraft={addDraft}
        clearSelection={() => {
          selection.set(null);
          area?.clearSelection();
        }}
        onCommentModeChange={(open) => {
          commenting = open;
          pressHeld = false;
          marked.set(open && selected ? [selected] : null);
        }}
        onPressHeld={(held) => { pressHeld = held; }}
        focusChatInput={focusChatInput}
        isMobile={isMobile()}
      />
    </View>
  );
}
