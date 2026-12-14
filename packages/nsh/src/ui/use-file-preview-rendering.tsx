import { computed, View } from "nsh";
import type { Accessor, JSX, ScrollRef } from "nsh";
import { Editor } from "nsh/base";

import { LARGE_FILE_CHAR_THRESHOLD } from "@/components/views/fileEditorContent";
import { shouldShowFileCanvas } from "@/components/views/files/fileCanvas";
import type { FileNode } from "@/components/views/files/view/fileViewTypes";
import { getLanguageFromExtension } from "@/lib/toolHelpers";
import { useUIStore } from "@/stores/useUIStore";

import type { BlockWidgetDef } from "./code-mirror-editor/code-mirror-editor";
import { buildCodeMirrorCommentWidgets } from "./code-mirror-comment-widgets";
import type { useFileComments } from "./use-file-comments";

type FileComments = ReturnType<typeof useFileComments>;

export type PreviewScroller = ScrollRef | null;

export type FilePreviewScrollPosition = {
  setScroller: (node: PreviewScroller) => void;
  restore: () => void;
};

export type MarkdownDocumentAssets = {
  filePath: string;
  workspaceRoot: string | null;
  onOpenFile: (absolutePath: string) => void;
  colorScheme: "light" | "dark";
};

export type EditorCodeMetrics = { lineHeight: number; style?: Readonly<Record<string, string>> };

export type UseFilePreviewRenderingArgs = {
  draft: { draftContent: string };
  editor: { wrapLines: boolean };
  fileComments: Pick<FileComments, "cancel" | "commentText" | "deleteDraft" | "editingDraftId" | "filesLineDrafts" | "handleSaveComment" | "isDragging" | "lineSelection" | "markdownPreviewRef" | "setCommentText" | "setLineSelection" | "startEdit">;
  fileDocument: { fileError: string | null; fileLoading: boolean; filePositionKey: string; loadedFilePath: string | null };
  fileEditorExtensions: { editorCode: EditorCodeMetrics | null; pierreTheme?: unknown };
  fileKinds: { canMountCanvas: boolean; canUseShikiFileView: boolean; hasCanvas: boolean; isJson: boolean; isMarkdown: boolean };
  filePreviewModes: { getMdViewMode: () => "preview" | "edit" };
  markdownPreview: { mdPreviewContainerRef: { current: PreviewScroller } };
  scope: { panelRoot: string | null; root: string };
  tabs: { selectedFile: FileNode | null; selectedFilePath: string | null };
  themes: { currentTheme: { metadata: { variant: "light" | "dark" } } };
  viewModes: { canvasViewMode: "preview" | "edit"; jsonViewMode: "tree" | "text"; mdViewMode: "preview" | "edit"; textViewMode: "view" | "edit" };
  filePreviewScrollPosition?: (positionKey: string | null) => FilePreviewScrollPosition;
};

export type FilePreviewRendering = {
  blockWidgets: Accessor<BlockWidgetDef[]>;
  showCanvas: Accessor<boolean>;
  setMainPreviewScroller: (node: PreviewScroller) => void;
  setMainMarkdownScroller: (node: PreviewScroller) => void;
  markdownDocumentAssets: Accessor<MarkdownDocumentAssets | undefined>;
  isLargeFile: Accessor<boolean>;
  renderShikiFileView: (file: FileNode, content: string) => JSX.Element;
};

const NO_SCROLL_POSITION: FilePreviewScrollPosition = { setScroller: () => undefined, restore: () => undefined };

const fontSizeOf = (metrics: EditorCodeMetrics | null): number | undefined => {
  const size = Number.parseFloat(metrics?.style?.["--text-code"] ?? "");
  return Number.isFinite(size) ? size : undefined;
};

export function useFilePreviewRendering(args: UseFilePreviewRenderingArgs): FilePreviewRendering {
  const blockWidgets = computed((): BlockWidgetDef[] => {
    const comments = args.fileComments;
    return buildCodeMirrorCommentWidgets({
      drafts: comments.filesLineDrafts,
      editingDraftId: comments.editingDraftId,
      commentText: comments.commentText,
      onTextChange: comments.setCommentText,
      selection: comments.lineSelection,
      isDragging: comments.isDragging,
      fileLabel: args.tabs.selectedFile?.path ?? "",
      newWidgetId: "files-new-comment-input",
      mapDraftToRange: (draft) => ({ start: draft.startLine, end: draft.endLine }),
      onSave: comments.handleSaveComment,
      onCancel: () => {
        comments.setLineSelection(null);
        comments.cancel();
      },
      onEdit: (draft) => {
        comments.startEdit(draft);
        comments.setLineSelection({ start: draft.startLine, end: draft.endLine });
      },
      onDelete: comments.deleteDraft,
    });
  });

  const previewReady = () => {
    const { fileError, fileLoading, loadedFilePath } = args.fileDocument;
    return !fileLoading && !fileError && loadedFilePath === args.tabs.selectedFilePath;
  };
  const showCanvas = computed(() => Boolean(args.tabs.selectedFilePath) && shouldShowFileCanvas({
    hasCanvas: args.fileKinds.hasCanvas,
    viewMode: args.viewModes.canvasViewMode,
    previewReady: previewReady(),
    mountable: args.fileKinds.canMountCanvas,
  }));
  const codePreviewActive = () => previewReady() && args.fileKinds.canUseShikiFileView && args.viewModes.textViewMode === "view"
    && !(args.fileKinds.isJson && args.viewModes.jsonViewMode === "tree");
  const markdownPreviewActive = () => previewReady() && args.fileKinds.isMarkdown && args.filePreviewModes.getMdViewMode() === "preview";

  const scrollPosition = (key: string | null) => args.filePreviewScrollPosition?.(key) ?? NO_SCROLL_POSITION;
  const codeScroll = computed(() => scrollPosition(codePreviewActive() ? `${args.fileDocument.filePositionKey}:code` : null));
  const markdownScroll = computed(() => scrollPosition(markdownPreviewActive() ? `${args.fileDocument.filePositionKey}:markdown` : null));

  const setMainPreviewScroller = (node: PreviewScroller) => {
    codeScroll().setScroller(node);
  };
  const setMainMarkdownScroller = (node: PreviewScroller) => {
    args.fileComments.markdownPreviewRef.current = node;
    args.markdownPreview.mdPreviewContainerRef.current = node;
    markdownScroll().setScroller(node);
  };

  const openLinkedFile = (absolutePath: string) => {
    const panelRoot = args.scope.panelRoot;
    if (!panelRoot) return;
    useUIStore.getState().openContextFile(panelRoot, absolutePath);
  };
  const markdownDocumentAssets = computed((): MarkdownDocumentAssets | undefined => {
    const enabled = args.fileKinds.isMarkdown && args.viewModes.mdViewMode === "preview" && !args.fileDocument.fileLoading;
    const filePath = args.tabs.selectedFile?.path ?? null;
    if (!enabled || !filePath) return undefined;
    return {
      filePath,
      workspaceRoot: args.scope.root || null,
      onOpenFile: openLinkedFile,
      colorScheme: args.themes.currentTheme.metadata.variant === "light" ? "light" : "dark",
    };
  });

  const isLargeFile = computed(() => args.draft.draftContent.length > LARGE_FILE_CHAR_THRESHOLD);

  const renderShikiFileView = (file: FileNode, content: string): JSX.Element => {
    const metrics = args.fileEditorExtensions.editorCode;
    return (
      <View class={isLargeFile() ? "w-full flex-1 min-h-0" : "h-full w-full"}>
        <Editor
          value={content}
          readOnly
          language={getLanguageFromExtension(file.path) || file.name}
          accessibilityLabel={file.name}
          softWrap={args.editor.wrapLines}
          lineNumbers
          folding={false}
          activeLine={false}
          indentGuides={false}
          scrollBeyondLastLine={false}
          fontSize={fontSizeOf(metrics)}
          lineHeight={metrics?.lineHeight}
          class="flex-1 min-h-0 bg-background"
          onLayout={() => codeScroll().restore()}
        />
      </View>
    );
  };

  return {
    blockWidgets,
    showCanvas,
    setMainPreviewScroller,
    setMainMarkdownScroller,
    markdownDocumentAssets,
    isLargeFile,
    renderShikiFileView,
  };
}
