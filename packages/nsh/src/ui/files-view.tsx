import { computed, Text, untracked, View } from "nsh";
import type { JSX } from "nsh";

import type { FilesViewProps as ReactFilesViewProps } from "@/components/views/files/view/fileViewTypes";
import { getRuntimeKey } from "@/lib/runtime-switch";

import { t, translate } from "../lib/i18n";
import { currentTitleBar } from "../host/title-bar";
import { useHook } from "../state/hooks/use-hook";
import { Dialogs } from "./file-operation-dialogs";
import { fileContentBranch, renderFileContent } from "./render-file-content";
import { renderFileDiscardDialog } from "./render-file-discard-dialog";
import { renderFileExtensionNotice } from "./render-file-extension-notice";
import { renderFileHtmlPreview } from "./render-file-html-preview";
import { renderFileImageFullscreen } from "./render-file-image-fullscreen";
import { FileMarkdownPreview, renderFileMarkdownPreview } from "./render-file-markdown-preview";
import { FileSourceEditor, renderFileSourceEditor } from "./render-file-source-editor";
import { renderFileTreePanel } from "./render-file-tree-panel";
import { FileViewerShell } from "./render-file-viewer";
import { documentKindOf, FileDocumentPreview, FileMediaPreview, FileTablePreview, useArtifactPreview } from "./use-artifact-preview";
import { useFileAssets } from "./use-file-assets";
import { useFileCanvas, useFileCanvasState } from "./use-file-canvas";
import { useFileComments } from "./use-file-comments";
import { useFilePreviewRendering } from "./use-file-preview-rendering";
import { useFileToolbar } from "./use-file-toolbar";
import { useFileTreeRendering } from "./use-file-tree-rendering";

const imageBarClass = () => {
  const { height, startInset, endInset } = currentTitleBar();
  return `min-h-[${height}px] ps-[${startInset}px] pe-[${endInset}px]`;
};

type Content = Parameters<typeof renderFileContent>[0];
type Tree = Parameters<typeof renderFileTreePanel>[0];
type FileAssets = ReturnType<typeof useFileAssets>;
type Comments = ReturnType<typeof useFileComments>;
type Preview = ReturnType<typeof useFilePreviewRendering>;
type CanvasState = ReturnType<typeof useFileCanvasState>;
type Canvas = ReturnType<typeof useFileCanvas>;
type Artifacts = ReturnType<typeof useArtifactPreview>;
type Frame = { visible: boolean; isMobile: boolean; onCloseFile?: (path: string) => void };

export type FilesViewBindings = {
  assets: Omit<Parameters<typeof useFileAssets>[0], "isMobile" | "t">;
  comments: Omit<Parameters<typeof useFileComments>[0], "isMobile" | "visible">;
  preview: Omit<Parameters<typeof useFilePreviewRendering>[0], "fileComments">;
  toolbar: Omit<Parameters<typeof useFileToolbar>[0], "fileAssets" | "fileComments" | "canvasState" | "isMobile" | "t" | "testID">;
  artifacts: Omit<Parameters<typeof useArtifactPreview>[0], "fileAssets" | "t">;
  canvas: Omit<Parameters<typeof useFileCanvas>[0], "canvasState" | "fileAssets" | "filePreviewRendering" | "t" | "testID">;
  content: Omit<Content, "artifacts" | "fileAssets" | "fileCanvas" | "filePreviewRendering" | "htmlContent" | "markdownContent" | "sourceEditor" | "testID">;
  html: (assets: FileAssets) => Omit<Parameters<typeof renderFileHtmlPreview>[0], "t" | "testID">;
  markdown: Omit<Parameters<typeof renderFileMarkdownPreview>[0], "fileComments" | "filePreviewRendering" | "t" | "testID">;
  source: (comments: Comments, preview: Preview) => Omit<Parameters<typeof renderFileSourceEditor>[0], "filePreviewRendering" | "isMobile" | "visible" | "t" | "testID">;
  extension: (canvas: Canvas) => Omit<Parameters<typeof renderFileExtensionNotice>[0], "t">;
  treeRows: Omit<Parameters<typeof useFileTreeRendering>[0], "isMobile" | "testID">;
  tree: Omit<Tree, "fileTreeRendering" | "memoryKey" | "memoryReady" | "t" | "testID">;
  searchResultsFor?: { directory: string; query: string } | null;
  dialogs: Parameters<typeof Dialogs>[0];
  discard: (frame: Frame) => Omit<Parameters<typeof renderFileDiscardDialog>[0], "t">;
  imageFullscreen: (artifacts: Artifacts) => Omit<Parameters<typeof renderFileImageFullscreen>[0], "t" | "testID">;
  uploadElements?: JSX.Element;
};

export type FilesViewProps = ReactFilesViewProps & {
  isMobile?: boolean;
  showMobilePageContent?: boolean;
  bindings?: FilesViewBindings;
  canvasState?: CanvasState;
  testID?: string;
};

export function FilesView(props: FilesViewProps) {
  const bound = computed(() => props.bindings !== undefined);
  return () => bound() ? <BoundFilesView {...props} bindings={props.bindings as FilesViewBindings} /> : (
    <View testID={props.testID} class="h-full min-h-0 overflow-hidden bg-background">
      <View class="p-3"><Text class="text-sm text-muted-foreground">{t("filesView.editor.pickFileFromTree")}</Text></View>
    </View>
  );
}

function BoundFilesView(props: FilesViewProps & { bindings: FilesViewBindings }) {
  const b = () => props.bindings;
  // BoundEditor passes these from hooks that rerun on every editor change (focus included). As values
  // compared by ===, a rerun that keeps them reruns nothing: the slot below would otherwise wrap the
  // viewer in a new view and move the focused editor, which drops its focus.
  const mobile = computed(() => props.isMobile === true);
  const mobilePageContent = computed(() => props.showMobilePageContent === true);
  const visible = () => props.visible !== false;
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const canvasState = props.canvasState ?? useFileCanvasState();
  const outsidePresses = new Set<() => void>();
  const comments = useFileComments({
    get draft() { return b().comments.draft; },
    get editor() { return b().comments.editor; },
    get fileDocument() { return b().comments.fileDocument; },
    get tabs() { return b().comments.tabs; },
    get isMobile() { return mobile(); },
    get visible() { return visible(); },
    inlineCommentController: b().comments.inlineCommentController,
    lineNumberDragSelection: b().comments.lineNumberDragSelection,
    subscribeOutsidePress: b().comments.subscribeOutsidePress ?? ((handler) => {
      outsidePresses.add(handler);
      return () => { outsidePresses.delete(handler); };
    }),
  });
  const assets = useHook(() => useFileAssets({ ...b().assets, isMobile: mobile(), t }));
  const treeRows = useFileTreeRendering({
    get externalActions() { return b().treeRows.externalActions; },
    get fileDirectory() { return b().treeRows.fileDirectory; },
    get fileOpening() { return b().treeRows.fileOpening; },
    get operations() { return b().treeRows.operations; },
    get scope() { return b().treeRows.scope; },
    get tabs() { return b().treeRows.tabs; },
    get uploads() { return b().treeRows.uploads; },
    get alwaysShowActions() { return b().treeRows.alwaysShowActions; },
    get files() { return b().treeRows.files; },
    get guestActions() { return b().treeRows.guestActions; },
    get isBrowserClient() { return b().treeRows.isBrowserClient; },
    get isMobile() { return mobile(); },
    normalizePath: b().treeRows.normalizePath,
    toggleWithMotion: b().treeRows.toggleWithMotion,
    testID: id("tree-row"),
  });
  const preview = useFilePreviewRendering({
    get draft() { return b().preview.draft; },
    get editor() { return b().preview.editor; },
    fileComments: comments,
    get fileDocument() { return b().preview.fileDocument; },
    get fileEditorExtensions() { return b().preview.fileEditorExtensions; },
    get fileKinds() { return b().preview.fileKinds; },
    get filePreviewModes() { return b().preview.filePreviewModes; },
    get markdownPreview() { return b().preview.markdownPreview; },
    get scope() { return b().preview.scope; },
    get tabs() { return b().preview.tabs; },
    get themes() { return b().preview.themes; },
    get viewModes() { return b().preview.viewModes; },
    filePreviewScrollPosition: b().preview.filePreviewScrollPosition,
  });
  const canvas = useFileCanvas({
    canvasState,
    get draft() { return b().canvas.draft; },
    fileAssets: { loadCanvasBytes: () => assets().loadCanvasBytes() },
    get fileDocument() { return b().canvas.fileDocument; },
    get fileKinds() { return b().canvas.fileKinds; },
    get filePreviewModes() { return b().canvas.filePreviewModes; },
    filePreviewRendering: { get showCanvas() { return preview.showCanvas(); } },
    get fileSaving() { return b().canvas.fileSaving; },
    get tabs() { return b().canvas.tabs; },
    get viewModes() { return b().canvas.viewModes; },
    get files() { return b().canvas.files; },
    get focusProps() { return b().canvas.focusProps; },
    t,
    testID: id("canvas"),
  });
  const sourceKey = computed(() => b().source(comments, preview).fileDocument.filePositionKey);
  const tableArgs = () => ({ ...b().artifacts, fileAssets: assets() });
  const tableContent = computed(() => {
    void sourceKey();
    return <FileTablePreview args={tableArgs} />;
  });
  const mediaPath = computed(() => {
    const { fileDocument, fileKinds, tabs } = b().artifacts;
    const shows = fileKinds.isSelectedMedia && !fileDocument.fileLoading && !fileDocument.fileError && !assets().isPdfAssetAuthLoading;
    return shows ? tabs.selectedFile?.path : undefined;
  });
  const mediaContent = computed(() => {
    void sourceKey();
    void mediaPath();
    return <FileMediaPreview args={tableArgs} />;
  });
  const documentKey = computed(() => {
    const { fileDocument, tabs } = b().artifacts;
    const kind = fileDocument.fileLoading || fileDocument.fileError || assets().isPdfAssetAuthLoading ? null : documentKindOf(tableArgs());
    return kind ? `${kind}:${fileDocument.fileContentRevision}:${tabs.selectedFile?.path}` : null;
  });
  const documentContent = computed(() => {
    void sourceKey();
    const kind = documentKey() && untracked(() => documentKindOf(tableArgs()));
    return kind ? <FileDocumentPreview kind={kind} args={tableArgs} /> : null;
  });
  const artifacts = computed(() => useArtifactPreview({ ...tableArgs(), tableContent, mediaContent, documentContent }));
  const toolbar = useFileToolbar({
    get draft() { return b().toolbar.draft; },
    get fileKinds() { return b().toolbar.fileKinds; },
    get viewModes() { return b().toolbar.viewModes; },
    get diagram() { return b().toolbar.diagram; },
    get editor() { return b().toolbar.editor; },
    get filePreviewModes() { return b().toolbar.filePreviewModes; },
    get externalActions() { return b().toolbar.externalActions; },
    get fileSaving() { return b().toolbar.fileSaving; },
    get tabs() { return b().toolbar.tabs; },
    get runtime() { return b().toolbar.runtime; },
    get modeActions() { return b().toolbar.modeActions; },
    get sourceActions() { return b().toolbar.sourceActions; },
    get fileActions() { return b().toolbar.fileActions; },
    get clipboard() { return b().toolbar.clipboard; },
    get saveButtons() { return b().toolbar.saveButtons; },
    get saveShortcut() { return b().toolbar.saveShortcut; },
    get fileAssets() { return assets(); },
    get isMobile() { return mobile(); },
    fileComments: comments,
    canvasState,
    t,
    testID: id("toolbar"),
  });
  const sourceArgs = () => ({ ...b().source(comments, preview), filePreviewRendering: { blockWidgets: preview.blockWidgets() }, onPressOutsideComment: () => { for (const handler of [...outsidePresses]) handler(); }, isMobile: mobile(), visible: visible(), t, testID: id("source") });
  const sourceEditor = computed(() => {
    void sourceKey();
    return <FileSourceEditor args={sourceArgs} />;
  });
  const markdownPreview = computed(() => {
    void sourceKey();
    return <FileMarkdownPreview args={() => ({ ...b().markdown, fileComments: comments, filePreviewRendering: preview, t: translate, testID: id("markdown") })} />;
  });
  const contentOptions = () => ({
    ...b().content,
    artifacts: artifacts(),
    fileAssets: assets(),
    fileCanvas: canvas,
    filePreviewRendering: { renderShikiFileView: preview.renderShikiFileView, showCanvas: preview.showCanvas() },
    htmlContent: () => renderFileHtmlPreview({ ...b().html(assets()), t: translate, testID: id("html") }),
    markdownContent: () => markdownPreview(),
    sourceEditor: () => sourceEditor(),
    testID: id("content"),
  });
  const branch = computed(() => fileContentBranch(contentOptions()));
  const content = computed(() => branch() === "source" ? sourceEditor() : branch() === "markdown" ? markdownPreview() : branch() === "table" ? tableContent() : renderFileContent(contentOptions()));
  const hasFile = computed(() => Boolean(b().content.tabs.selectedFile));
  const discard = () => b().discard({ visible: visible(), isMobile: mobile(), onCloseFile: props.onCloseFile });
  const discardDialog = renderFileDiscardDialog({
    get closeState() { return discard().closeState; },
    get draft() { return discard().draft; },
    get fileClosing() { return discard().fileClosing; },
    get testID() { return id("discard"); },
  });
  const fullscreen = () => b().imageFullscreen(artifacts());
  const imageFullscreen = renderFileImageFullscreen({
    get artifacts() { return fullscreen().artifacts; },
    get fileDocument() { return fullscreen().fileDocument; },
    get imageFullscreen() { return fullscreen().imageFullscreen; },
    get tabs() { return fullscreen().tabs; },
    get closeTabShortcut() { return fullscreen().closeTabShortcut; },
    get barClass() { return imageBarClass(); },
    get testID() { return id("image-fullscreen"); },
    t,
  });
  const viewerShell = (
    <FileViewerShell
      commentPanel={() => comments.wholeFileCommentPanel}
      content={content}
      discardDialog={() => discardDialog}
      extensionNotice={() => renderFileExtensionNotice({ ...b().extension(canvas), t })}
      hasFile={hasFile}
      toolbar={() => toolbar.renderFileToolbar()}
      testID={id("viewer")}
    />
  );
  const viewerSlot = <View class="min-h-0 min-w-0 flex-1 overflow-hidden bg-background">{viewerShell}</View>;
  const tree = () => {
    const host = b();
    const { scope, search, fileDirectory } = host.tree;
    const query = search.debouncedSearchQuery.trim();
    const base = `tree:${getRuntimeKey()}:${scope.root ?? ""}`;
    const memoryKey = query ? `${base}:search:${scope.currentDirectory}:${query}` : base;
    const memoryReady = query ? !search.searching && host.searchResultsFor?.directory === scope.currentDirectory && host.searchResultsFor?.query === query
      : Boolean(scope.root && fileDirectory.childrenByDir[scope.root]) && !fileDirectory.loadErrorsByDir[scope.root ?? ""] && !search.searching && search.searchResults.length === 0;
    return renderFileTreePanel({ ...host.tree, fileTreeRendering: treeRows, memoryKey, memoryReady, t, testID: id("tree") });
  };
  return (
    <View testID={props.testID} class="relative h-full min-h-0 flex-row overflow-hidden bg-background">
      <Dialogs
        activeDialog={b().dialogs.activeDialog}
        dialogData={b().dialogs.dialogData}
        dialogInputValue={b().dialogs.dialogInputValue}
        onDialogInputChange={(value) => b().dialogs.onDialogInputChange(value)}
        isDialogSubmitting={b().dialogs.isDialogSubmitting}
        onDialogSubmit={(event) => b().dialogs.onDialogSubmit(event)}
        onClose={() => b().dialogs.onClose()}
        inputRef={b().dialogs.inputRef}
        layerStyle={b().dialogs.layerStyle}
        backdropClass={b().dialogs.backdropClass}
        testID={b().dialogs.testID ?? id("dialogs")}
      />
      {imageFullscreen}
      {b().uploadElements}
      {comments.codeSelectionComment.menu}
      {mobile() && !mobilePageContent() ? tree() : viewerSlot}
    </View>
  );
}
