import "../../src/host/storage";

import { host, platform, signal, View } from "nsh";

import type { FileNode } from "@/components/views/files/view/fileViewTypes";
import type { RuntimeAPIs } from "@/lib/api/types";
import { getRuntimeKey } from "@/lib/runtime-switch";

import { showLocale } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { FilesView, type FilesViewBindings } from "../../src/ui/files-view";
import { ARCHIVE, FILE, FILES_UNIT, filesState, READ_ERROR, ROOT, TEXT } from "../../src/ui/files-view.states";
import { probe } from "../probe";

const noop = () => undefined;
const complete = () => Promise.resolve();
const files: RuntimeAPIs["files"] = {
  listDirectory: async (directory) => ({ directory, entries: [{ ...FILE, isDirectory: false }] }), search: async () => [], createDirectory: async () => ({ success: true, path: ROOT }),
  readFile: async (path: string) => ({ path, content: TEXT }), writeFile: async (path: string) => ({ success: true, path }),
};
const runtime: RuntimeAPIs["runtime"] = { platform: "web", isDesktop: false, isVSCode: false };
const viewModes = {
  textViewMode: "edit", htmlViewMode: "edit", mdViewMode: "preview", canvasViewMode: "preview", drawioViewMode: "preview",
  jsonViewMode: "tree", mermaidViewMode: "preview", tableViewMode: "table", canvasViewModeByPathRef: { current: {} }, setCanvasViewMode: noop,
} as const;

export function FilesViewFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const state = filesState(String(host.params.unit ?? ""));
  const archive = host.params.archive === "true";
  const selected = signal<FileNode | null>(archive ? ARCHIVE : state.selected || state.reopen ? FILE : null);
  const shown = signal(state.visible);
  const revision = signal(0);
  const mobileFile = signal(state.reopen === true);
  const draftText = signal(TEXT);
  const showSearch = signal(false);
  const showSymbols = signal(false);
  const searchText = signal("");
  const treeError = signal(state.treeError === true);
  const dialog = signal<"createFile" | "createFolder" | "rename" | "delete" | null>(null);
  const dialogName = signal("");
  const nodes = signal<FileNode[]>([FILE]);
  const ready = signal(!state.locale);
  if (state.locale) void showLocale(state.locale).then(() => ready.set(true));

  const fileDocument = {
    get fileContent() { return TEXT; },
    get fileLoading() { return state.loading === true; },
    get fileError() { return state.error ? READ_ERROR : null; },
    get editorDocumentPath() { return selected()?.path ?? null; },
    get loadedFilePath() { return state.loading || state.error ? null : selected()?.path ?? null; },
    get filePositionKey() { return selected()?.path ?? ""; },
    get fileContentRevision() { return revision(); }, artifactSize: TEXT.length, desktopImageSrc: "", lastLoadedFileStatRef: { current: null },
    pendingPathMoveRef: { current: null }, setFileError: noop,
  };
  const tabs = {
    get selectedFile() { return selected(); }, get selectedFilePath() { return selected()?.path ?? ""; },
    get selectedFilePathRef() { return { current: selected()?.path ?? "" }; },
    get openPaths() { return selected() ? [FILE.path] : []; },
    selectedFileIsOutsideWorkspace: false, selectedFileReadOptions: { allowOutsideWorkspace: false, directory: ROOT },
    resolveFileReadOptions: () => ({ allowOutsideWorkspace: false }), expandedPathSet: new Set<string>(), toggleExpandedPath: noop,
  };
  const scope = { root: ROOT, panelRoot: ROOT, currentDirectory: ROOT, treeEnabled: state.mobile === true, get runtimeKey() { return getRuntimeKey(); }, gitStatus: null };
  const draft = { get draftContent() { return draftText(); }, setDraftContent: (next: string) => draftText.set(next), setIsSaving: noop, isSaving: false, autoSaveEnabled: false, autoSaveStatus: "idle" as const, setAutoSaveEnabled: noop };
  const editor = {
    editorViewRef: { current: null }, editorWrapperRef: { current: null }, fileEditorKeymap: "default" as const,
    get isSearchOpen() { return showSearch(); }, get isSymbolsOpen() { return showSymbols(); },
    setIsSearchOpen: (next: boolean | ((current: boolean) => boolean)) => showSearch.set(next instanceof Function ? next(showSearch()) : next), setIsSymbolsOpen: (next: boolean | ((current: boolean) => boolean)) => showSymbols.set(next instanceof Function ? next(showSymbols()) : next),
    setEditorViewReadyNonce: noop, wrapLines: false, handleToolbarDropdownOpenChange: noop, isGoToLineOpen: false, setIsGoToLineOpen: noop,
  };
  const fileKinds = {
    canEdit: true, canCopyPath: false, isTextFile: true, canUseShikiFileView: false, canMountCanvas: false, hasCanvas: false, binaryCanvas: false,
    guestFileEditor: null, get displaySelectedPath() { return selected()?.path ?? ""; }, hasUnknownEncoding: false, suggestExcalidrawExtension: false,
    isDrawio: false, isHtml: false, isJson: false, isMarkdown: false, isSelectedFont: false, isSelectedImage: false, isSelectedMedia: false,
    isSelectedPdf: false, isSelectedSvg: false, isTable: false, isMermaid: false, isNotebook: false, isSelectedVideo: false, isSvgSource: false, isUnsupportedBinary: archive,
  };
  const editDraft = (content: string) => { draftText.set(content); probe(`edit:${content}`)(); };
  const fileSaving = { editDraft, readFileStat: async () => null, saveNow: async () => true, isDirty: false, saveDraft: async () => true };
  const filePreviewModes = { getMdViewMode: () => "preview" as const, diagramEditorXml: "", handleDiagramChange: noop, handleCanvasUnsupported: noop, saveHtmlViewMode: noop };
  const diagram = { drawioRemountNonce: 0, diagramSaved: false };
  const markdownPreview = { mdPreviewContainerRef: { current: null }, focusMdPreviewContainer: noop, mdPreviewFindFocusNonce: 0, mdPreviewFindOpen: false, mdPreviewOutlineOpen: false, setMdPreviewFindOpen: noop, setMdPreviewOutlineOpen: noop };
  const externalActions = { canReveal: false, handleRevealPath: noop, handleOpenInApp: complete, loadOpenInApps: complete, onThisComputer: false, openInApps: [], openInCacheStale: false };
  const operations = { canCreateFile: true, canCreateFolder: true, canDelete: true, canRename: true, handleOpenDialog: (kind: "createFile" | "createFolder" | "rename" | "delete") => { dialog.set(kind); dialogName.set(""); probe(`dialog:${kind}`)(); } };
  const uploads = { canUpload: false, isUploading: false, pickFiles: noop };
  const fileOpening = { handleSelectFile: async (file: FileNode) => { selected.set(file); mobileFile.set(true); probe(`open:${file.path}`)(); } };
  const fileDirectory = {
    get childrenByDir(): Record<string, FileNode[]> { return treeError() ? {} : { [ROOT]: nodes() }; }, get loadErrorsByDir(): Record<string, string> { return treeError() ? { [ROOT]: READ_ERROR } : {}; },
    refreshRoot: async () => { treeError.set(false); probe("refresh")(); }, loadDirectory: complete, refreshDirectory: complete, loadedDirsRef: { current: new Set([ROOT]) },
  };
  const search = {
    get searchQuery() { return searchText(); }, get debouncedSearchQuery() { return searchText(); }, setSearchQuery: (text: string) => searchText.set(text),
    get searchResults() { return searchText() && FILE.name.toLowerCase().includes(searchText().toLowerCase()) ? [FILE] : []; }, searching: false,
  };
  const imageFullscreen = { available: false, open: false, setOpen: noop };
  const bindings: FilesViewBindings = {
    assets: { draft, fileDocument, fileKinds, fileSaving, scope, tabs, viewModes, files, runtime, host: { runtimeFetch: (_path, { query }) => { probe(`read:${query.path}`)(); return new Promise(noop); } } },
    comments: { draft, editor, fileDocument, tabs },
    preview: { draft, editor, fileDocument, fileEditorExtensions: { editorCode: null }, fileKinds, filePreviewModes, markdownPreview, scope, tabs, themes: { currentTheme: { metadata: { variant: "light" } } }, viewModes },
    toolbar: { draft, fileKinds, viewModes, diagram, editor, filePreviewModes, externalActions, fileSaving, tabs, runtime },
    artifacts: { draft, fileSaving, fileDocument, fileFreshness: { reloadSelectedFile: noop }, fileKinds, imageFullscreen, imageNavigation: { imageNeighbors: undefined }, layout: { suppressFileLoadingIndicator: !state.mobile }, tabs, viewModes, files },
    canvas: { draft, fileDocument, fileKinds, filePreviewModes, fileSaving, tabs, viewModes, files },
    content: { diagram, draft, fileDocument, fileKinds, filePreviewModes, tabs, viewModes },
    html: () => ({ fileAssets: { htmlPreview: { status: "idle" }, annotateWhenLoadedRef: { current: null }, htmlPreviewAnnotation: { isAnnotating: false, toggle: noop }, htmlPreviewFrameRef: noop }, fileDocument, tabs, runtime }),
    markdown: { fileDocument, fileEditorExtensions: { previewFontStyle: {} }, markdownPreview, tabs },
    source: (comments) => ({ draft, fileSaving, editor, fileComments: comments, fileDocument, fileEditorExtensions: { applyGitBaseline: noop, editorExtensions: [] }, fileKinds, mobileKeyboard: { nudgeEditorSelectionAboveKeyboard: noop }, navigationMask: { shouldMaskEditorForPendingNavigation: false } }),
    extension: (fileCanvas) => ({ fileCanvas, fileKinds }),
    treeRows: { externalActions, fileDirectory, fileOpening, operations, scope, tabs, uploads, alwaysShowActions: state.mobile === true, files, guestActions: [], isBrowserClient: true },
    tree: { fileDirectory, fileOpening, operations, scope, search, tabs, uploads },
    dialogs: {
      get activeDialog() { return dialog(); },
      dialogData: { path: ROOT },
      get dialogInputValue() { return dialogName(); },
      onDialogInputChange: (value: string) => dialogName.set(value),
      isDialogSubmitting: false,
      onDialogSubmit: async () => {
        const name = dialogName().trim();
        if (!name) return;
        const kind = dialog() === "createFolder" ? "directory" : "file";
        const path = `${ROOT}/${name}`;
        nodes.set([...nodes(), { name, path, type: kind }]);
        probe(`create:${kind}:${path}`)();
        dialog.set(null);
      },
      onClose: () => dialog.set(null),
    },
    discard: () => ({ closeState: { confirmDiscardOpen: false, setConfirmDiscardOpen: noop }, draft, fileClosing: { askedDraftClose: null, discardAndContinue: noop, discardDraftsAndClose: noop, saveAndContinue: complete, saveDraftsAndClose: complete, savingDrafts: false } }),
    imageFullscreen: (artifacts) => ({ artifacts, fileDocument, imageFullscreen, tabs }),
  };
  const boundAgain = (): FilesViewBindings => ({
    ...bindings,
    assets: { ...bindings.assets, tabs: { ...tabs, resolveFileReadOptions: () => ({ allowOutsideWorkspace: false }) } },
    artifacts: { ...bindings.artifacts },
  });
  return () => ready() ? (
    <View testID="fixture" class="bg-background" style={{ width: state.width ?? 680, height: 460, direction: state.locale === "ar" ? "rtl" : "ltr" }}>
      <FilesView testID={FILES_UNIT} visible={shown()} isMobile={state.mobile} showMobilePageContent={mobileFile()} bindings={shown() === false && archive ? boundAgain() : bindings} />
      {archive ? (
        <View class="absolute bottom-0 left-0 flex-row">
          <Button testID="files-toggle" label="Toggle the panel" onPress={() => shown.set(shown() === false)} />
          <Button testID="files-changed" label="Change the file" onPress={() => revision.set(revision() + 1)} />
        </View>
      ) : null}
    </View>
  ) : null;
}
