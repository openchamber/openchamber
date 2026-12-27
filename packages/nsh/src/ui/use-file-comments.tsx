import { computed, effect, signal, untracked } from "nsh";
import type { JSX, ViewRef } from "nsh";
import type { EditorProps } from "nsh/base";

import { isWholeFileComment } from "@/components/comments/wholeFileComment";
import type { SelectedLineRange } from "@/components/views/files/view/fileViewTypes";
import { textLineSource } from "@/lib/commentAnchor";
import type { CommentLineSource } from "@/lib/commentAnchor";
import { getLanguageFromExtension } from "@/lib/toolHelpers";
import type { InlineCommentDraft } from "@/stores/useInlineCommentDraftStore";

import { ScrollableOverlay } from "./scrollable-overlay";
import { useCodeSelectionComment } from "./use-code-selection-comment";
import { InlineCommentsContext } from "./inline-comments";
import { useWholeFileComment } from "./use-whole-file-comment";

type StoreRange = {
  startLine: number;
  endLine: number;
  side?: "original" | "modified";
};

export type InlineCommentControllerOptions = {
  source: "file";
  fileLabel: string | null;
  language: string;
  getCodeForRange: (range: SelectedLineRange) => string;
  toStoreRange: (range: SelectedLineRange) => StoreRange;
  fromDraftRange: (draft: InlineCommentDraft) => SelectedLineRange;
  lineSource?: (range: SelectedLineRange) => CommentLineSource | null;
  contentVersion?: unknown;
  onSelectionMoved?: (range: SelectedLineRange) => void;
};

export type InlineCommentController = {
  readonly drafts: InlineCommentDraft[];
  readonly selection: SelectedLineRange | null;
  setSelection: (range: SelectedLineRange | null) => void;
  readonly commentText: string;
  setCommentText: (text: string) => void;
  readonly editingDraftId: string | null;
  saveComment: (text: string, range?: SelectedLineRange) => boolean;
  cancel: () => void;
  reset: () => void;
  startEdit: (draft: InlineCommentDraft) => void;
  deleteDraft: (draft: InlineCommentDraft) => void;
};

export type LineNumberDragSelectionOptions = {
  readonly lineSelection: SelectedLineRange | null;
  setLineSelection: (range: SelectedLineRange | null) => void;
  onClear: () => void;
  readonly isMobile: boolean;
};

export type LineNumberDragSelection = {
  readonly isDragging: boolean;
  onLineNumberSelectionChange: LineNumberSelectionHandler;
  isDragReleaseClick: () => boolean;
};

export type FileEditorView = {
  state: { selection: { main: { empty: boolean; head: number } } };
  dispatch: (spec: { selection: { anchor: number } }) => void;
};

export type ElementRef = { current: ViewRef | null };

type LineNumberSelectionHandler = NonNullable<EditorProps["onLineNumberSelectionChange"]>;

type WholeFileComment = ReturnType<typeof useWholeFileComment>;
type CodeSelectionComment = ReturnType<typeof useCodeSelectionComment>;

export type FileComments = {
  readonly lineSelection: SelectedLineRange | null;
  setLineSelection: (next: SelectedLineRange | null) => void;
  readonly wholeFileCommentPanel: JSX.Element;
  markdownPreviewRef: ElementRef;
  readonly commentText: string;
  setCommentText: (text: string) => void;
  readonly editingDraftId: string | null;
  cancel: () => void;
  startEdit: (draft: InlineCommentDraft) => void;
  deleteDraft: (draft: InlineCommentDraft) => void;
  readonly filesLineDrafts: InlineCommentDraft[];
  wholeFileComment: WholeFileComment;
  codeSelectionComment: CodeSelectionComment;
  readonly isDragging: boolean;
  onLineNumberSelectionChange: LineNumberSelectionHandler;
  handleSaveComment: (text: string, range?: SelectedLineRange) => boolean;
};

export type UseFileCommentsParams = {
  draft: {
    setDraftContent: (content: string) => void;
    setIsSaving: (saving: boolean) => void;
  };
  editor: { editorViewRef: { current: FileEditorView | null } };
  fileDocument: {
    readonly fileContent: string;
    readonly fileLoading: boolean;
    readonly loadedFilePath: string | null;
    pendingPathMoveRef: { current: { from: string; to: string } | null };
  };
  tabs: { readonly selectedFile: { path: string } | null | undefined };
  readonly isMobile: boolean;
  readonly visible: boolean;
  inlineCommentController?: (options: InlineCommentControllerOptions) => InlineCommentController;
  lineNumberDragSelection?: (options: LineNumberDragSelectionOptions) => LineNumberDragSelection;
  subscribeOutsidePress?: (handler: () => void) => () => void;
};

const normalizeLineRange = (range: SelectedLineRange): SelectedLineRange => ({
  ...range,
  start: Math.min(range.start, range.end),
  end: Math.max(range.start, range.end),
});

const extractSelectedCode = (content: string, range: SelectedLineRange): string => {
  const lines = content.split("\n");
  const startLine = Math.max(1, range.start);
  const endLine = Math.min(lines.length, range.end);
  if (startLine > endLine) return "";
  return lines.slice(startLine - 1, endLine).join("\n");
};

function localCommentController(): InlineCommentController {
  const selection = signal<SelectedLineRange | null>(null);
  const commentText = signal("");
  const editingDraftId = signal<string | null>(null);
  const reset = () => {
    selection.set(null);
    commentText.set("");
    editingDraftId.set(null);
  };
  return {
    get drafts() {
      return [];
    },
    get selection() {
      return selection();
    },
    setSelection: (range) => selection.set(range),
    get commentText() {
      return commentText();
    },
    setCommentText: (text) => commentText.set(text),
    get editingDraftId() {
      return editingDraftId();
    },
    saveComment: () => false,
    cancel: reset,
    reset,
    startEdit: (draft) => {
      selection.set(normalizeLineRange({ start: draft.startLine, end: draft.endLine }));
      commentText.set(draft.text);
      editingDraftId.set(draft.id);
    },
    deleteDraft: () => undefined,
  };
}

function editorLineNumberDragSelection(options: LineNumberDragSelectionOptions): LineNumberDragSelection {
  const dragging = signal(false);
  return {
    get isDragging() {
      return dragging();
    },
    onLineNumberSelectionChange: ({ range, phase }) => {
      dragging.set(phase === "start" || phase === "drag");
      options.setLineSelection(range);
      if (!range) options.onClear();
    },
    isDragReleaseClick: () => false,
  };
}

export function useFileComments(params: UseFileCommentsParams): FileComments {
  const lineSelection = signal<SelectedLineRange | null>(null);
  const setLineSelection = (next: SelectedLineRange | null) => lineSelection.set(next);
  const selectedPath = () => params.tabs.selectedFile?.path;

  const markdownPreviewRef: ElementRef = { current: null };

  const commentLineSource = computed(() => {
    const { fileContent, fileLoading, loadedFilePath } = params.fileDocument;
    return fileContent && !fileLoading && loadedFilePath === selectedPath() ? textLineSource(fileContent) : null;
  });

  const createController: (options: InlineCommentControllerOptions) => InlineCommentController =
    params.inlineCommentController ?? InlineCommentsContext() ?? localCommentController;
  const controller = createController({
    source: "file",
    get fileLabel() {
      return selectedPath() ?? null;
    },
    get language() {
      const path = selectedPath();
      return path ? getLanguageFromExtension(path) || "text" : "text";
    },
    getCodeForRange: (range) => extractSelectedCode(params.fileDocument.fileContent, normalizeLineRange(range)),
    toStoreRange: (range) => ({ startLine: range.start, endLine: range.end }),
    fromDraftRange: (draft) => ({ start: draft.startLine, end: draft.endLine }),
    lineSource: () => commentLineSource(),
    get contentVersion() {
      return commentLineSource();
    },
    onSelectionMoved: (range) => lineSelection.set(range),
  });

  const filesLineDrafts = computed(() => controller.drafts.filter((draft) => !isWholeFileComment(draft)));

  const wholeFileComment = useWholeFileComment({
    get fileLabel() {
      return selectedPath() ?? "";
    },
    source: "file",
  });

  const dragSelection = (params.lineNumberDragSelection ?? editorLineNumberDragSelection)({
    get lineSelection() {
      return lineSelection();
    },
    setLineSelection: (range) => lineSelection.set(range),
    onClear: () => controller.cancel(),
    get isMobile() {
      return params.isMobile;
    },
  });

  const NO_PATH_YET = Symbol("no path yet");
  let resetFor: string | undefined | typeof NO_PATH_YET = NO_PATH_YET;
  effect(() => {
    const path = selectedPath();
    if (path === resetFor) return;
    resetFor = path;
    untracked(() => {
      if (params.fileDocument.pendingPathMoveRef.current?.to === path) return;
      lineSelection.set(null);
      controller.reset();
    });
  });

  effect(() => {
    const range = lineSelection();
    untracked(() => controller.setSelection(range));
  });

  effect(() => {
    const active = lineSelection() !== null || controller.editingDraftId !== null;
    const subscribe = params.subscribeOutsidePress;
    if (!active || !subscribe) return;
    const handleOutsidePress = () => {
      if (dragSelection.isDragReleaseClick()) return;
      if (!untracked(() => controller.commentText).trim()) {
        lineSelection.set(null);
        controller.cancel();
      }
    };
    let unsubscribe: (() => void) | null = null;
    const timeoutId = setTimeout(() => {
      unsubscribe = subscribe(handleOutsidePress);
    }, 100);
    return () => {
      clearTimeout(timeoutId);
      unsubscribe?.();
    };
  });

  effect(() => {
    if (!params.isMobile || !lineSelection()) return;
    const view = params.editor.editorViewRef.current;
    if (!view) return;
    const main = view.state.selection.main;
    if (!main.empty) {
      view.dispatch({ selection: { anchor: main.head } });
    }
  });

  const handleSaveComment = (text: string, range?: SelectedLineRange): boolean => {
    const finalRange = range ?? untracked(lineSelection) ?? undefined;
    if (range) {
      lineSelection.set(range);
    }
    const saved = controller.saveComment(text, finalRange);
    if (saved) lineSelection.set(null);
    return saved;
  };

  const wholeFileCommentPanel = () =>
    wholeFileComment.editor || wholeFileComment.cards ? (
      <ScrollableOverlay outerClass="max-h-[50%] shrink-0 border-b border-edge-muted" disableHorizontal>
        {wholeFileComment.editor}
        {wholeFileComment.cards}
      </ScrollableOverlay>
    ) : null;

  const codeSelectionComment = useCodeSelectionComment({
    get filePath() {
      return selectedPath() ?? null;
    },
    get scope() {
      return String(params.visible);
    },
  });

  return {
    get lineSelection() {
      return lineSelection();
    },
    setLineSelection,
    get wholeFileCommentPanel() {
      return wholeFileCommentPanel;
    },
    markdownPreviewRef,
    get commentText() {
      return controller.commentText;
    },
    setCommentText: (text) => controller.setCommentText(text),
    get editingDraftId() {
      return controller.editingDraftId;
    },
    cancel: () => controller.cancel(),
    startEdit: (draft) => controller.startEdit(draft),
    deleteDraft: (draft) => controller.deleteDraft(draft),
    get filesLineDrafts() {
      return filesLineDrafts();
    },
    wholeFileComment,
    codeSelectionComment,
    get isDragging() {
      return dragSelection.isDragging;
    },
    onLineNumberSelectionChange: (event) => dragSelection.onLineNumberSelectionChange(event),
    handleSaveComment,
  };
}
