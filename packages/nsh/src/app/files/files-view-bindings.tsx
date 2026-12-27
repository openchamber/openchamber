import { cleanup, computed, signal } from "nsh";
import type { Accessor } from "nsh";
import type { EditorRef } from "nsh/base";

import * as ZoneInteractiveContext from "@/components/layout/zoneInteractiveContext";
import { gitBaselineTarget } from "@/components/views/files/gitBaselineTarget";
import { useHtmlPreviewUrl } from "@/components/views/files/useHtmlPreviewUrl";
import { useRawAssetUrl } from "@/components/views/files/useRawAssetUrl";
import { useTableDelimiter } from "@/components/views/files/view/useTableDelimiter";
import * as FileEncodingSaveError from "@/components/views/files/view/fileEncodingSaveError";
import * as FileViewEntries from "@/components/views/files/view/fileViewEntries";
import * as FileViewKinds from "@/components/views/files/view/fileViewKinds";
import * as FileViewPaths from "@/components/views/files/view/fileViewPaths";
import type { FilesViewProps } from "@/components/views/files/view/fileViewTypes";
import { useFileDraftAutoSaver } from "@/hooks/useFileDraftAutoSaver";
import { useGuestActions } from "@/hooks/useGuestSurfaces";
import { useRuntimeAPIs } from "@/hooks/useRuntimeAPIs";
import { getContextFileSizeLimitMessage } from "@/lib/contextFileOpenGuard";
import { isBrowserClientRuntime, isDesktopLocalOriginActive, openDesktopFileInApp, openDesktopPath } from "@/lib/desktop";
import { useDeviceInfo } from "@/lib/device";
import { useDirectoryShowHidden } from "@/lib/directoryShowHidden";
import * as FileDrafts from "@/lib/fileDrafts";
import * as FilePathMoves from "@/lib/filePathMoves";
import { useFilesViewShowGitignored } from "@/lib/filesViewShowGitignored";
import { useI18n } from "@/lib/i18n";
import { whenLayoutSettled } from "@/lib/layoutAnimation";
import { traitsOf } from "@/lib/locations/traits";
import { useDraftRemoteTarget } from "@/lib/locations/useDraftRemoteTarget";
import { isRelayModeActive } from "@/lib/relay/runtime-tunnel";
import { readAssetBlob, runtimeAssetsNeedFetch } from "@/lib/runtime-asset";
import { runtimeFetch } from "@/lib/runtime-fetch";
import { syncScheduledTaskLoops } from "@/lib/scheduledTasksApi";
import { sessionEvents } from "@/lib/sessionEvents";
import { formatShortcutForDisplay } from "@/lib/shortcuts/bindings";
import { getEffectiveShortcutCombo } from "@/lib/shortcuts/effectiveCombo";
import { watchFileOnScreen } from "@/lib/watchedFiles";
import { useEnterpriseMode } from "@/stores/useEnterprisePolicyStore";
import { useFilesViewTabsStore } from "@/stores/useFilesViewTabsStore";
import { useEffectiveGitDirectory, useGitStatus, useGitStore } from "@/stores/useGitStore";
import { useOpenInAppsStore } from "@/stores/useOpenInAppsStore";
import { useUIStore } from "@/stores/useUIStore";

import { buildFileActions } from "../../ported/components/views/files/view/buildFileActions";
import { buildFileModeActions } from "../../ported/components/views/files/view/buildFileModeActions";
import { buildFileSourceActions } from "../../ported/components/views/files/view/buildFileSourceActions";
import { useFileClipboard } from "../../ported/components/views/files/view/useFileClipboard";
import { useFileCloseState, useFileClosing } from "../../ported/components/views/files/view/useFileClosing";
import { useFileDirectory } from "../../ported/components/views/files/view/useFileDirectory";
import { useFileDraftReset } from "../../ported/components/views/files/view/useFileDraftReset";
import { useFileDocument } from "../../ported/components/views/files/view/useFileDocument";
import { useFileEditor, useFileEditorExtensions, useFileEditorPanels } from "../../ported/components/views/files/view/useFileEditorExtensions";
import { useFileExternalActions } from "../../ported/components/views/files/view/useFileExternalActions";
import { useFileFreshness } from "../../ported/components/views/files/view/useFileFreshness";
import { useFileImageFullscreen } from "../../ported/components/views/files/view/useFileImageFullscreen";
import { useFileImageNavigation } from "../../ported/components/views/files/view/useFileImageNavigation";
import { useFileEditorKeybinds, useFileKeybinds } from "../../ported/components/views/files/view/useFileKeybinds";
import { useFileKinds } from "../../ported/components/views/files/view/useFileKinds";
import { useFileLanguage } from "../../ported/components/views/files/view/useFileLanguage";
import { useFileLayout } from "../../ported/components/views/files/view/useFileLayout";
import { useFileMarkdownOutline, useFileMarkdownPreview } from "../../ported/components/views/files/view/useFileMarkdownPreview";
import { useFileMobileKeyboard } from "../../ported/components/views/files/view/useFileMobileKeyboard";
import { useFileNavigation, useFileNavigationMask, useFileNavigationRequests } from "../../ported/components/views/files/view/useFileNavigation";
import { useFileOpening } from "../../ported/components/views/files/view/useFileOpening";
import { useFileOperations } from "../../ported/components/views/files/view/useFileOperations";
import { createFocusContainer } from "../../ported/components/views/files/view/focus-container";
import type { FocusContainer } from "../../ported/components/views/files/view/focus-container";
import { useFileDiagram, useFilePreviewModes, useFileViewModes } from "../../ported/components/views/files/view/useFilePreviewModes";
import { useFileDraft, useFileSaving } from "../../ported/components/views/files/view/useFileSaving";
import { useFileSaveButtons } from "../../ported/components/views/files/view/useFileSaveButtons";
import { useFileScope } from "../../ported/components/views/files/view/useFileScope";
import { useFileSearch } from "../../ported/components/views/files/view/useFileSearch";
import { useFileTabs } from "../../ported/components/views/files/view/useFileTabs";
import { useFileThemes } from "../../ported/components/views/files/view/useFileThemes";
import { useFileUploads } from "../../ported/components/views/files/view/useFileUploads";
import { RegisterCloseTabContext } from "../../host/close-tab-place";
import type { RegisterCloseTab } from "../../host/close-tab-place";
import { useHook } from "../../state/hooks/use-hook";
import { createFileEditorSupport } from "../../ui/code-mirror-editor/file-editor-support";
import type { FilesViewBindings } from "../../ui/files-view";
import { toast } from "../../ui/toast";
import { createDeferredCanvasRemount } from "./canvas-remount";
import { RegisterFileTabClose } from "./tab-close";
import type { FileEditorView } from "../../ui/use-file-comments";
import type { PreviewScroller } from "../../ui/use-file-preview-rendering";
import type { FileAssetsHost } from "../../ui/use-file-assets";
import type { useFileCanvasState } from "../../ui/use-file-canvas";

type CanvasState = ReturnType<typeof useFileCanvasState>;

export type FilesViewBindingsOptions = {
  canvasState: CanvasState;
  directory: Accessor<string>;
  visible: Accessor<boolean>;
  onCloseFile: FilesViewProps["onCloseFile"];
};

const tabsModules = { useFilesViewTabsStore, ...FileViewPaths };
const directoryModules = { ...FileViewPaths, ...FileViewEntries };
const savingModules = {
  ...FileViewPaths,
  ...FileViewKinds,
  ...FileEncodingSaveError,
  runtimeFetch,
  ...FilePathMoves,
  sessionEvents,
  syncScheduledTaskLoops,
  ...FileDrafts,
  useFileDraftAutoSaver,
};
const openingModules = {
  whenLayoutSettled,
  ...FilePathMoves,
  useFilesViewTabsStore,
  getContextFileSizeLimitMessage,
  ...FileDrafts,
  ...FileViewPaths,
  ...FileViewEntries,
  ...FileViewKinds,
};
const freshnessModules = { ...FilePathMoves, watchFileOnScreen, normalizePath: FileViewPaths.normalizePath };
const kindsModules = { ...FileViewPaths, ...FileViewKinds, useEnterpriseMode };
const previewModesModules = { ...FileViewKinds, useFilesViewTabsStore, ...FilePathMoves, ...FileEncodingSaveError, ...FileDrafts };
const assetsHost: FileAssetsHost = {
  useTableDelimiter,
  isRelayModeActive,
  runtimeAssetsNeedFetch,
  useHtmlPreviewUrl,
  useRawAssetUrl,
  runtimeFetch,
  readAssetBlob,
  get desktopLocalOriginActive() { return isDesktopLocalOriginActive(); },
  openDesktopPath,
  isPathWithinRoot: FileViewPaths.isPathWithinRoot,
  getDisplayPath: FileViewPaths.getDisplayPath,
  requestGitRefresh: (request) => sessionEvents.requestGitRefresh(request),
  loadDocumentExport: () => import("@/components/views/files/previews/documentExport"),
};
const externalModules = { ...FileViewPaths, openDesktopFileInApp, openDesktopPath, traitsOf, useOpenInAppsStore };

function useFilesViewHooks(
  options: FilesViewBindingsOptions,
  visible: boolean,
  canvasFocusRef: { current: FocusContainer | null },
  remount: ReturnType<typeof createDeferredCanvasRemount>,
  registerCloseTab: RegisterCloseTab,
) {
  const { onCloseFile } = options;
  remount.useCommittedRemounts();
  const canvasState = remount.hookCanvasState;
  const scopeModules = {
    ...ZoneInteractiveContext,
    useGitStatus,
    useGitStore,
    useDirectoryShowHidden,
    useFilesViewShowGitignored,
    useEffectiveDirectory: options.directory,
    useDraftRemoteTarget,
    normalizePath: FileViewPaths.normalizePath,
  };
  const { t } = useI18n();
  const { files, git, runtime } = useRuntimeAPIs();
  const { isMobile, isTablet } = useDeviceInfo();
  const guestActions = useGuestActions();
  const isBrowserClient = isBrowserClientRuntime(runtime.platform);
  const alwaysShowActions = isMobile || isTablet;
  const themes = useFileThemes();
  const scope = useFileScope({ isMobile, visible, modules: scopeModules });
  const layout = useFileLayout({ isMobile });
  const tabs = useFileTabs({ scope, modules: tabsModules });
  const viewModes = useFileViewModes();
  const fileDocument = useFileDocument({ scope });
  const draft = useFileDraft();
  const diagram = useFileDiagram();
  const editor = useFileEditor();
  const markdownPreview = useFileMarkdownPreview();
  const closeState = useFileCloseState();
  const navigationRequests = useFileNavigationRequests();
  const externalActions = useFileExternalActions({ scope, tabs, files, t, modules: externalModules });
  const fileDirectory = useFileDirectory({ fileDocument, layout, scope, tabs, files, modules: directoryModules });
  const operations = useFileOperations({ fileDirectory, fileDocument, layout, scope, tabs, files, isMobile, t });
  const search = useFileSearch({ scope });
  const fileSaving = useFileSaving({ canvasState, diagram, draft, fileDocument, scope, tabs, files, t, modules: savingModules });
  useFileDraftReset({ draft, fileDocument, tabs });
  const fileOpening = useFileOpening({
    canvasState, closeState, diagram, draft, fileDirectory, fileDocument, fileSaving, layout, scope, search, tabs,
    viewModes, isMobile, runtime, t, visible, modules: openingModules,
  });
  const fileFreshness = useFileFreshness({ diagram, draft, fileDocument, fileSaving, scope, tabs, t, visible, modules: freshnessModules });
  const fileClosing = useFileClosing({
    canvasState, closeState, draft, fileDocument, fileOpening, fileSaving, layout, scope, tabs, isMobile, onCloseFile, visible, registerCloseTab,
  });
  const fileKinds = useFileKinds({ canvasState, draft, fileDocument, scope, tabs, viewModes, files, modules: kindsModules });
  const clipboard = useFileClipboard({ fileDocument, fileKinds, t });
  const filePreviewModes = useFilePreviewModes({
    canvasState, diagram, draft, fileDocument, fileKinds, fileSaving, markdownPreview, scope, tabs, viewModes, files,
    isMobile, t, modules: previewModesModules,
  });
  const saveButtons = useFileSaveButtons({ canvasState, diagram, filePreviewModes, fileSaving, tabs });
  useFileKeybinds({
    canvasState: { canvasFocusRef }, editor, fileSaving, markdownPreview,
    isMarkdownPreview: () => fileKinds.isMarkdown && filePreviewModes.getMdViewMode() === "preview", isMobile,
  });
  const imageFullscreen = useFileImageFullscreen({ fileKinds, tabs, isMobile, visible });
  const imageNavigation = useFileImageNavigation({
    fileDirectory, fileKinds, imageFullscreen, scope, tabs, files, visible, modules: FileViewPaths,
  });
  const navigationMask = useFileNavigationMask({ fileDocument, fileKinds, navigationRequests, tabs });
  useFileEditorPanels({ editor, fileKinds, isMobile });
  useFileMarkdownOutline({ fileKinds, markdownPreview, tabs, viewModes });
  const fileLanguage = useFileLanguage({ tabs });
  useFileNavigation({
    closeState, draft, editor, fileDocument, fileKinds, fileOpening, navigationRequests, scope, tabs, viewModes,
  });
  const mobileKeyboard = useFileMobileKeyboard({ editor, isMobile });
  useFileEditorKeybinds({ editor, fileKinds, viewModes, isMobile });
  const fileEditorExtensions = useFileEditorExtensions({ editor, fileLanguage, tabs, isMobile });
  const gitDirectory = useEffectiveGitDirectory(scope.currentDirectory || null);
  const sourcePath = visible && fileKinds.sourceEditorShown && fileDocument.loadedFilePath === tabs.selectedFile?.path
    ? fileDocument.loadedFilePath : null;
  const gitTarget = gitBaselineTarget(sourcePath, scope.currentDirectory, gitDirectory);
  const gitGutter = useGitStore((state) => {
    if (!gitTarget) return null;
    const status = state.directories.get(gitTarget.directory)?.status;
    const entry = status?.files.find((file) => file.path === gitTarget.relativePath);
    return JSON.stringify([state.runtimeKey, gitTarget.directory, gitTarget.relativePath, status?.current, entry]);
  });
  return {
    t, clipboard,
    files, runtime, isMobile, alwaysShowActions, guestActions, isBrowserClient, themes, scope, layout, tabs, viewModes,
    fileDocument, draft, diagram, editor, markdownPreview, closeState, externalActions, fileDirectory, operations, search,
    fileSaving, saveButtons, fileOpening, fileFreshness, fileClosing, fileKinds, filePreviewModes, imageFullscreen, imageNavigation,
    navigationMask, mobileKeyboard, fileEditorExtensions, git, gitDirectory, gitGutter, sourcePath,
  };
}

const collapsingSelection = (editor: EditorRef): FileEditorView => ({
  state: { selection: { main: { empty: false, head: 0 } } },
  dispatch: () => {
    void editor.selections().then((selections) => {
      const spans = selections.some(({ anchor, head }) => anchor.line !== head.line || anchor.column !== head.column);
      if (spans) editor.setSelections(selections.map(({ head }) => ({ anchor: head, head })));
    });
  },
});

export function createFilesViewBindings(options: FilesViewBindingsOptions) {
  const { container: canvasFocus, focusProps: canvasFocusProps } = createFocusContainer();
  const canvasFocusRef = { current: canvasFocus };
  const remount = createDeferredCanvasRemount(options.canvasState);
  const registerCloseTab = RegisterCloseTabContext();
  const hooks = useHook(() => useFilesViewHooks(options, options.visible(), canvasFocusRef, remount, registerCloseTab));
  const gutterTheme = computed(() => hooks().themes.currentTheme);
  const editorSupport = createFileEditorSupport({
    path: computed(() => hooks().sourcePath),
    projectDirectory: computed(() => hooks().scope.currentDirectory),
    gitDirectory: computed(() => hooks().gitDirectory),
    gitStatusKey: computed(() => hooks().gitGutter),
    git: computed(() => hooks().git),
    text: computed(() => hooks().draft.draftContent),
    colors: () => {
      const { syntax, status } = gutterTheme().colors;
      return {
        added: syntax.highlights?.diffAdded ?? status.success,
        modified: syntax.highlights?.diffModified ?? status.info,
        deleted: syntax.highlights?.diffRemoved ?? status.error,
      };
    },
    isNewInGit: () => {
      const h = hooks();
      const target = gitBaselineTarget(h.sourcePath, h.scope.currentDirectory, h.gitDirectory);
      if (!target) return false;
      const entry = useGitStore.getState().directories.get(target.directory)?.status?.files
        .find((file) => file.path === target.relativePath);
      return !!entry && (entry.index === "?" || entry.index === "A" || entry.working_dir === "?");
    },
    panelRoot: computed(() => hooks().scope.panelRoot),
    view: () => hooks().editor.editorViewRef.current ?? undefined,
    listDirectory: async (directory) => {
      try {
        const listing = await hooks().files.listDirectory(directory);
        return new Map(listing.entries.map((entry) => [entry.name, entry.isDirectory]));
      } catch {
        return null;
      }
    },
    openFile: (panelRoot, path) => useUIStore.getState().openContextFile(panelRoot, path),
    reportImport: ({ status }, path) => {
      toast.error(hooks().t(status === "missing" ? "filesView.editor.importNotFound" : "filesView.editor.importLookupFailed", { path }));
    },
    jsonSyntaxMessage: () => hooks().t("filesView.editor.jsonSyntaxError"),
  });
  const registerClose = RegisterFileTabClose();
  if (registerClose) cleanup(registerClose((paths, close) => hooks().fileClosing.closeFiles(paths, close)));
  let markdownScroller: PreviewScroller = null;
  const markdownContainerRef = {
    get current() { return markdownScroller; },
    set current(node: PreviewScroller) {
      markdownScroller = node;
      hooks().markdownPreview.mdPreviewContainerRef.current = node;
    },
  };
  const commentEditor = {
    editorViewRef: {
      get current() {
        const editor = hooks().editor.editorViewRef.current;
        return editor ? collapsingSelection(editor) : null;
      },
    },
  };
  const uploads = useFileUploads({
    fileDirectory: { refreshDirectory: (directory) => hooks().fileDirectory.refreshDirectory(directory) },
    scope: { get root() { return hooks().scope.root; } },
    files: { get uploadFile() { return hooks().files.uploadFile; } },
  });
  const bindings = computed((): FilesViewBindings => {
    const h = hooks();
    const { files, runtime, scope, tabs, viewModes, fileDocument, draft, diagram, editor, markdownPreview, closeState } = h;
    const { externalActions, fileDirectory, operations, search, fileSaving, fileOpening, fileFreshness, fileClosing } = h;
    const { fileKinds, filePreviewModes, imageFullscreen, imageNavigation, navigationMask, mobileKeyboard, fileEditorExtensions } = h;
    const modeActions = buildFileModeActions({ fileKinds, filePreviewModes, viewModes, t: h.t });
    return {
      assets: { draft, fileDocument, fileKinds, fileSaving, scope, tabs, viewModes, files, runtime, host: assetsHost },
      comments: { draft, editor: commentEditor, fileDocument, tabs },
      preview: {
        draft, editor, fileDocument, fileEditorExtensions, fileKinds, filePreviewModes,
        markdownPreview: { mdPreviewContainerRef: markdownContainerRef }, scope, tabs, themes: h.themes, viewModes,
      },
      toolbar: {
        draft, fileKinds, viewModes, diagram, editor, filePreviewModes, externalActions, fileSaving, tabs, runtime,
        modeActions,
        sourceActions: buildFileSourceActions({ draft, editor, fileKinds, markdownPreview, modeActions, viewModes, isMobile: h.isMobile, t: h.t }),
        clipboard: h.clipboard,
        saveButtons: h.saveButtons,
        saveShortcut: formatShortcutForDisplay(getEffectiveShortcutCombo("save_file", draft.shortcutOverrides)),
        fileActions: (context) => buildFileActions({ ...context, clipboard: h.clipboard, fileKinds, tabs, files, isMobile: h.isMobile, t: h.t }),
      },
      artifacts: { draft, fileSaving, fileDocument, fileFreshness, fileKinds, imageFullscreen, imageNavigation, layout: h.layout, tabs, viewModes, files },
      canvas: { draft, fileDocument, fileKinds, filePreviewModes, fileSaving, tabs, viewModes, files, focusProps: canvasFocusProps },
      content: {
        diagram: {
          drawioRemountNonce: diagram.drawioRemountNonce,
          diagramEditorRef: (handle) => { diagram.diagramEditorRef.current = handle; },
        },
        draft, fileDocument, fileKinds, filePreviewModes, tabs, viewModes,
      },
      html: (assets) => ({
        fileAssets: {
          annotateWhenLoadedRef: assets.annotateWhenLoadedRef,
          htmlPreview: assets.htmlPreview,
          htmlPreviewAnnotation: assets.htmlPreviewAnnotation,
          htmlPreviewFrameRef: (node) => { assets.htmlPreviewFrameRef.current = node; },
        },
        fileDocument, tabs, runtime,
      }),
      markdown: { fileDocument, fileEditorExtensions, markdownPreview, tabs },
      source: (fileComments) => ({
        draft, fileSaving, editor, fileComments, fileDocument, fileKinds, mobileKeyboard, navigationMask,
        fileEditorExtensions: {
          ...fileEditorExtensions,
          editorExtensions: {
            ...fileEditorExtensions.editorExtensions,
            decorations: editorSupport.decorations(),
            diagnostics: editorSupport.diagnostics(),
            gitHunks: editorSupport.gitHunks,
            onDefinitionRequest: editorSupport.onDefinitionRequest,
            onUserEdit: editorSupport.onUserEdit,
          },
        },
      }),
      extension: (fileCanvas) => ({ fileCanvas, fileKinds }),
      treeRows: {
        externalActions, fileDirectory, fileOpening, operations, scope, tabs, uploads,
        alwaysShowActions: h.alwaysShowActions, files, guestActions: h.guestActions, isBrowserClient: h.isBrowserClient,
        normalizePath: FileViewPaths.normalizePath,
      },
      tree: {
        fileDirectory, fileOpening, operations, scope, tabs, uploads,
        search: {
          searchQuery: search.searchQuery,
          setSearchQuery: search.setSearchQuery,
          debouncedSearchQuery: search.debouncedSearchQuery,
          searchResults: search.searchResults,
          searching: search.searching,
          searchInputRef: (ref) => { search.searchInputRef.current = ref; },
        },
      },
      searchResultsFor: search.resultsFor,
      dialogs: {
        activeDialog: operations.activeDialog,
        dialogData: operations.dialogData,
        dialogInputValue: operations.dialogInputValue,
        onDialogInputChange: operations.setDialogInputValue,
        isDialogSubmitting: operations.isDialogSubmitting,
        onDialogSubmit: operations.handleDialogSubmit,
        onClose: operations.handleCloseDialog,
        inputRef: operations.dialogInputRef,
      },
      discard: () => ({ closeState, draft, fileClosing }),
      imageFullscreen: (artifacts) => ({ artifacts, fileDocument, imageFullscreen, tabs }),
      uploadElements: uploads.uploadElements,
    };
  });
  return {
    bindings,
    isMobile: () => hooks().isMobile,
    showMobilePageContent: () => hooks().layout.showMobilePageContent,
  };
}
